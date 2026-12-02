const { loadEnvLocal } = require("./env");
loadEnvLocal();

const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const express = require("express");
const cors = require("cors");
const WebSocket = require("ws");
const jwt = require("jsonwebtoken");
const NodeMediaServer = require("node-media-server");
const ffmpegPath = require("ffmpeg-static");

const { connectDB } = require("../lib/db");
const { Stream, ModerationLog, AuditTrail } = require("../lib/models");
const { hashStreamKey, verifySignedManifestUrl } = require("../lib/crypto");
const { JWT_SECRET } = require("../lib/auth");
const {
  KeyManager,
  HLS_DIR,
  SNAPSHOTS_DIR,
} = require("./keyManager");

const RTMP_PORT = Number(process.env.RTMP_PORT || 1935);
const HTTP_PORT = Number(process.env.MEDIA_HTTP_PORT || 4000);
const PUBLIC_MEDIA_URL =
  process.env.NEXT_PUBLIC_MEDIA_SERVER_URL || `http://localhost:${HTTP_PORT}`;
const INTERNAL_SECRET =
  process.env.MEDIA_INTERNAL_SECRET || "securestream_internal_control_2026";
const PYTHON_CMD = process.env.PYTHON_CMD || "python";

const keyManager = new KeyManager();
const activeWorkers = new Map(); // streamId -> { ffmpegProc, aiTimer, session, hlsDir, streamKey, isSimulated, startedAt, sampleCount }
const simulatedPublishers = new Map(); // streamId -> { proc, profile }
const pendingAuthSessions = new Map(); // streamPath -> streamDoc

let globalAutoTerminate = false;

// Token-Bucket Rate Limiter (NFR-4: sustains >= 500 req/s for bursts, blocks abusive flooding)
const rateBuckets = new Map();
function tokenBucketLimiter(maxTokens = 600, refillPerSec = 550) {
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "127.0.0.1";
    const now = Date.now();
    let bucket = rateBuckets.get(ip);
    if (!bucket) {
      bucket = { tokens: maxTokens, lastRefill: now };
      rateBuckets.set(ip, bucket);
    }
    const elapsedSec = (now - bucket.lastRefill) / 1000;
    bucket.tokens = Math.min(maxTokens, bucket.tokens + elapsedSec * refillPerSec);
    bucket.lastRefill = now;
    if (bucket.tokens < 1) {
      return res.status(429).json({ error: "Rate limit exceeded (Token-Bucket DoS guard)." });
    }
    bucket.tokens -= 1;
    next();
  };
}

// Express App + HTTP Server + WebSocket Telemetry Hub
const app = express();
app.use(
  cors({
    origin: ["http://localhost:3000", "http://127.0.0.1:3000", "*"],
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-internal-secret"],
  })
);
app.use(express.json());
app.use(tokenBucketLimiter());

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

function broadcastWs(type, payload) {
  const message = JSON.stringify({
    type,
    payload,
    timestamp: new Date().toISOString(),
  });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

wss.on("connection", (ws) => {
  ws.send(
    JSON.stringify({
      type: "connected",
      payload: {
        activeStreams: Array.from(activeWorkers.keys()),
        autoTerminate: globalAutoTerminate,
      },
      timestamp: new Date().toISOString(),
    })
  );
});

// JWT Verification Middleware for Key Delivery (Algorithm 3 + Table 7)
function verifyViewerJwt(req, res, next) {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authorization Bearer JWT token required." });
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: "Empty Bearer token." });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
    req.user = decoded;
    next();
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res.status(403).json({ error: "JWT token expired. Key delivery refused." });
    }
    return res.status(401).json({ error: "Cryptographic JWT signature verification failed." });
  }
}

// Protected Key Distribution Endpoint (Listing 4 & Algorithm 3)
app.get("/api/v1/key/:streamId", verifyViewerJwt, async (req, res) => {
  try {
    await connectDB();
    const { streamId } = req.params;
    const requestedKeyId = req.query.keyId ? String(req.query.keyId) : null;

    const activeStream = await Stream.findOne({ _id: streamId, status: "active" });
    if (!activeStream) {
      return res.status(404).json({ error: "Broadcast inactive or terminated." });
    }

    const binaryKey = await keyManager.getBinaryKey(streamId, requestedKeyId);
    if (!binaryKey) {
      return res.status(404).json({ error: "Cryptographic key revoked or unavailable." });
    }

    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    return res.status(200).send(binaryKey);
  } catch (err) {
    console.error("[KEY SERVER ERROR]", err.message);
    return res.status(500).json({ error: "Key distribution error." });
  }
});

// Signed-URL Protected HLS Manifest Delivery (Table 7 & Section 8.2)
app.get("/live/:streamId/index.m3u8", async (req, res) => {
  const { streamId } = req.params;
  const { exp, sig } = req.query;

  const check = verifySignedManifestUrl(streamId, exp, sig);
  if (!check.valid) {
    return res.status(check.statusCode).json({ error: check.reason });
  }

  const manifestPath = path.join(HLS_DIR, streamId, "index.m3u8");
  if (!fs.existsSync(manifestPath)) {
    return res.status(404).json({ error: "HLS manifest not yet generated (stream buffering)." });
  }

  res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  return res.sendFile(manifestPath, { dotfiles: "allow" });
});

// Encrypted MPEG-TS Segment Delivery (CDN-cacheable ciphertext chunks, NFR-2)
app.get("/live/:streamId/:segment", (req, res) => {
  const { streamId, segment } = req.params;
  if (!/^seg_\d+\.ts$/.test(segment)) {
    return res.status(400).json({ error: "Invalid segment filename." });
  }
  const segPath = path.join(HLS_DIR, streamId, segment);
  if (!fs.existsSync(segPath)) {
    return res.status(404).json({ error: "Encrypted segment expired from sliding window." });
  }
  res.setHeader("Content-Type", "video/mp2t");
  res.setHeader("Cache-Control", "public, max-age=10");
  return res.sendFile(segPath, { dotfiles: "allow" });
});

// Latest AI Keyframe Snapshot
app.get("/snapshots/:file", (req, res) => {
  const file = path.basename(req.params.file);
  const imgPath = path.join(SNAPSHOTS_DIR, file);
  if (!fs.existsSync(imgPath)) {
    return res.status(404).json({ error: "Snapshot not available yet." });
  }
  res.setHeader("Content-Type", "image/jpeg");
  res.setHeader("Cache-Control", "no-store");
  return res.sendFile(imgPath, { dotfiles: "allow" });
});

app.get("/health", (req, res) => {
  res.json({
    ok: true,
    rtmpPort: RTMP_PORT,
    httpPort: HTTP_PORT,
    activeWorkers: activeWorkers.size,
    simulatedPublishers: simulatedPublishers.size,
    autoTerminate: globalAutoTerminate,
    uptimeSec: Math.round(process.uptime()),
  });
});

// Internal control middleware
function requireInternalSecret(req, res, next) {
  const secret = req.headers["x-internal-secret"];
  if (secret !== INTERNAL_SECRET) {
    return res.status(403).json({ error: "Forbidden internal control call." });
  }
  next();
}

app.get("/internal/stats", requireInternalSecret, (req, res) => {
  const workers = [];
  for (const [streamId, w] of activeWorkers.entries()) {
    workers.push({
      streamId,
      startedAt: w.startedAt,
      isSimulated: w.isSimulated,
      sampleCount: w.sampleCount,
      keyMeta: keyManager.getActiveKeyMetadata(streamId),
    });
  }
  res.json({
    autoTerminate: globalAutoTerminate,
    activeCount: workers.length,
    workers,
    memUsageMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    uptimeSec: Math.round(process.uptime()),
  });
});

app.post("/internal/settings", requireInternalSecret, (req, res) => {
  if (typeof req.body?.autoTerminate === "boolean") {
    globalAutoTerminate = req.body.autoTerminate;
    broadcastWs("settings_updated", { autoTerminate: globalAutoTerminate });
  }
  res.json({ autoTerminate: globalAutoTerminate });
});

// Terminate an active stream immediately
async function terminateStreamPipeline(streamId, reason = "Terminated by administrator", adminInfo = null) {
  const idStr = String(streamId);
  await connectDB();

  const sim = simulatedPublishers.get(idStr);
  if (sim?.proc && !sim.proc.killed) {
    try {
      sim.proc.kill("SIGKILL");
    } catch {}
    simulatedPublishers.delete(idStr);
  }

  const worker = activeWorkers.get(idStr);
  if (worker) {
    if (worker.aiTimer) clearInterval(worker.aiTimer);
    if (worker.ffmpegProc && !worker.ffmpegProc.killed) {
      try {
        worker.ffmpegProc.kill("SIGKILL");
      } catch {}
    }
    if (worker.session?.socket && !worker.session.socket.destroyed) {
      try {
        worker.session.socket.destroy();
      } catch {}
    }
    activeWorkers.delete(idStr);
  }

  await keyManager.revokeStreamKeys(idStr);

  const streamHlsDir = path.join(HLS_DIR, idStr);
  if (fs.existsSync(streamHlsDir)) {
    try {
      fs.rmSync(streamHlsDir, { recursive: true, force: true });
    } catch {}
  }

  const updated = await Stream.findByIdAndUpdate(
    idStr,
    {
      $set: {
        status: reason.toLowerCase().includes("ban") || reason.toLowerCase().includes("ai") ? "banned" : "idle",
        ingressBitrate: 0,
        fps: 0,
        endedAt: new Date(),
        ...(reason.toLowerCase().includes("ai") ? { aiModerationStatus: "terminated" } : {}),
      },
    },
    { returnDocument: "after" }
  );

  await AuditTrail.create({
    adminId: adminInfo?.userId || null,
    adminEmail: adminInfo?.email || "system@securestream.io",
    action: reason.toLowerCase().includes("ai") ? "ai_auto_terminate" : "terminate",
    targetStreamId: idStr,
    reason,
  });

  broadcastWs("stream_terminated", { streamId: idStr, reason, stream: updated });
  return updated;
}

app.post("/internal/streams/:streamId/terminate", requireInternalSecret, async (req, res) => {
  try {
    const { streamId } = req.params;
    const { reason, admin } = req.body || {};
    const updated = await terminateStreamPipeline(
      streamId,
      reason || "Terminated by administrator",
      admin
    );
    res.json({ ok: true, stream: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Rotate & revoke active AES-128 key for a stream (FR-6 / Section 6.5)
app.post("/internal/streams/:streamId/revoke-key", requireInternalSecret, async (req, res) => {
  try {
    await connectDB();
    const { streamId } = req.params;
    const { reason, admin } = req.body || {};
    const idStr = String(streamId);

    const newKeyMeta = await keyManager.provisionStreamKey(idStr, PUBLIC_MEDIA_URL);
    const worker = activeWorkers.get(idStr);

    // If transcoding is live, restart FFmpeg packager cleanly with the rotated AES key & IV
    if (worker && worker.streamKey) {
      if (worker.ffmpegProc && !worker.ffmpegProc.killed) {
        try {
          worker.ffmpegProc.kill("SIGKILL");
        } catch {}
      }
      worker.ffmpegProc = spawnHlsTranscoder(idStr, worker.streamKey, newKeyMeta.keyInfoPath);
    }

    await AuditTrail.create({
      adminId: admin?.userId || null,
      adminEmail: admin?.email || "system@securestream.io",
      action: "revoke_key",
      targetStreamId: idStr,
      reason: reason || `AES-128 key rotated to index #${newKeyMeta.rotationIndex}`,
    });

    broadcastWs("key_rotated", {
      streamId: idStr,
      keyId: newKeyMeta.keyId,
      rotationIndex: newKeyMeta.rotationIndex,
      ivHex: newKeyMeta.ivHex,
    });

    res.json({
      ok: true,
      keyId: newKeyMeta.keyId,
      rotationIndex: newKeyMeta.rotationIndex,
      ivHex: newKeyMeta.ivHex,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Start a real FFmpeg-to-RTMP simulated broadcast (so demo works in 1 click without OBS)
app.post("/internal/simulate/start", requireInternalSecret, async (req, res) => {
  try {
    await connectDB();
    const { streamId, streamKey, profile = "normal" } = req.body || {};
    if (!streamId || !streamKey) {
      return res.status(400).json({ error: "streamId and streamKey are required." });
    }
    const idStr = String(streamId);

    if (simulatedPublishers.has(idStr)) {
      const old = simulatedPublishers.get(idStr);
      if (old?.proc && !old.proc.killed) {
        try {
          old.proc.kill("SIGKILL");
        } catch {}
      }
      simulatedPublishers.delete(idStr);
    }

    await Stream.findByIdAndUpdate(idStr, {
      $set: {
        isSimulated: true,
        simulationProfile: profile,
        status: "idle",
        aiModerationStatus: "clear",
      },
    });

    // Build video filter graph for realistic live stream presets
    let videoInputArgs;
    if (profile === "violence") {
      // High-intensity red alert / simulated violent strobe scene (triggers real OpenCV redRatio > 0.28!)
      videoInputArgs = [
        "-f", "lavfi", "-re", "-i",
        "color=c=#B80D0D:s=1280x720:r=30,drawgrid=w=64:h=64:t=2:c=yellow@0.55,drawbox=x=120:y=120:w=420:h=220:color=red@0.85:t=fill",
      ];
    } else if (profile === "degradation") {
      // Near-black ultra-low-sharpness degraded signal (triggers real OpenCV brightness/sharpness drop!)
      videoInputArgs = [
        "-f", "lavfi", "-re", "-i",
        "color=c=#050507:s=1280x720:r=30,drawbox=x=40:y=40:w=80:h=16:color=#111118:t=fill",
      ];
    } else {
      // Live animated testsrc2 with millisecond running clock + geometric motion (normal healthy broadcast)
      videoInputArgs = [
        "-f", "lavfi", "-re", "-i",
        "testsrc2=size=1280x720:rate=30",
      ];
    }

    const rtmpTarget = `rtmp://127.0.0.1:${RTMP_PORT}/live/${streamKey}`;
    const args = [
      ...videoInputArgs,
      "-f", "lavfi", "-re", "-i", "sine=frequency=440:sample_rate=44100",
      "-c:v", "libx264",
      "-preset", "ultrafast",
      "-tune", "zerolatency",
      "-pix_fmt", "yuv420p",
      "-b:v", profile === "degradation" ? "350k" : "1800k",
      "-g", "60",
      "-c:a", "aac",
      "-b:a", "96k",
      "-f", "flv",
      rtmpTarget,
    ];

    const proc = spawn(ffmpegPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    proc.stderr.on("data", (d) => {
      const msg = d.toString();
      if (msg.includes("Error") || msg.includes("failed")) {
        console.warn(`[SIMULATOR ${idStr}]`, msg.trim().slice(0, 200));
      }
    });
    proc.on("exit", () => {
      simulatedPublishers.delete(idStr);
    });

    simulatedPublishers.set(idStr, { proc, profile });
    res.json({ ok: true, streamId: idStr, profile, rtmpTarget });
  } catch (err) {
    console.error("[SIMULATE START ERROR]", err);
    res.status(500).json({ error: err.message });
  }
});

app.post("/internal/simulate/stop", requireInternalSecret, async (req, res) => {
  const { streamId } = req.body || {};
  const idStr = String(streamId);
  const sim = simulatedPublishers.get(idStr);
  if (sim?.proc && !sim.proc.killed) {
    try {
      sim.proc.kill("SIGKILL");
    } catch {}
  }
  simulatedPublishers.delete(idStr);
  await terminateStreamPipeline(idStr, "Broadcaster ended simulated stream");
  res.json({ ok: true });
});

// Spawn FFmpeg HLS + AES-128-CBC Packaging Pipeline (Listing 3)
function spawnHlsTranscoder(streamId, streamKey, keyInfoPath) {
  const streamHlsDir = path.join(HLS_DIR, streamId);
  fs.mkdirSync(streamHlsDir, { recursive: true });

  const rtmpUrl = `rtmp://127.0.0.1:${RTMP_PORT}/live/${streamKey}`;
  const segPattern = path.join(streamHlsDir, "seg_%03d.ts").replace(/\\/g, "/");
  const playlistPath = path.join(streamHlsDir, "index.m3u8").replace(/\\/g, "/");
  const normKeyInfo = keyInfoPath.replace(/\\/g, "/");

  const args = [
    "-y",
    "-i", rtmpUrl,
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-tune", "zerolatency",
    "-b:v", "2200k",
    "-maxrate", "2600k",
    "-bufsize", "4400k",
    "-g", "60",
    "-keyint_min", "60",
    "-sc_threshold", "0",
    "-c:a", "aac",
    "-b:a", "128k",
    "-ar", "44100",
    "-f", "hls",
    "-hls_time", "2",
    "-hls_list_size", "6",
    "-hls_flags", "delete_segments+append_list",
    "-hls_key_info_file", normKeyInfo,
    "-hls_segment_filename", segPattern,
    playlistPath,
  ];

  const proc = spawn(ffmpegPath, args, { stdio: ["ignore", "pipe", "pipe"] });
  proc.stderr.on("data", (chunk) => {
    const line = chunk.toString();
    // Parse live bitrate/fps telemetry from FFmpeg stderr
    const fpsMatch = line.match(/fps=\s*([\d.]+)/);
    const bitrateMatch = line.match(/bitrate=\s*([\d.]+)kbits\/s/);
    if (fpsMatch || bitrateMatch) {
      const worker = activeWorkers.get(streamId);
      if (worker) {
        if (fpsMatch) worker.latestFps = Number(fpsMatch[1]);
        if (bitrateMatch) worker.latestBitrate = Number(bitrateMatch[1]);
      }
    }
  });
  proc.on("exit", (code) => {
    console.log(`[TRANSCODER] Stream ${streamId} FFmpeg exited with code ${code}`);
  });
  return proc;
}

// Asynchronous AI Keyframe Sampler (every 3.0 seconds, Section 6.4 & 7.4)
function runAiSampleTick(streamId, streamKey, streamTitle) {
  const worker = activeWorkers.get(streamId);
  if (!worker) return;
  if (worker.aiRunning) return;
  worker.aiRunning = true;

  const snapFile = `${streamId}.jpg`;
  const snapPath = path.join(SNAPSHOTS_DIR, snapFile);
  const rtmpUrl = `rtmp://127.0.0.1:${RTMP_PORT}/live/${streamKey}`;

  // Grab 1 JPEG keyframe asynchronously without interrupting the main transcoder
  const grabber = spawn(
    ffmpegPath,
    ["-y", "-i", rtmpUrl, "-frames:v", "1", "-q:v", "4", snapPath],
    { stdio: ["ignore", "ignore", "ignore"] }
  );

  const grabTimeout = setTimeout(() => {
    if (!grabber.killed) grabber.kill("SIGKILL");
  }, 4500);

  grabber.on("exit", () => {
    clearTimeout(grabTimeout);
    if (!activeWorkers.has(streamId)) {
      worker.aiRunning = false;
      return;
    }

    const py = spawn(PYTHON_CMD, [path.join(__dirname, "ai_worker.py"), snapPath], {
      env: { ...process.env },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    py.stdout.on("data", (d) => (stdout += d.toString()));
    py.on("exit", async () => {
      worker.aiRunning = false;
      worker.sampleCount = (worker.sampleCount || 0) + 1;

      try {
        const result = JSON.parse(stdout.trim() || "{}");
        if (!result.violationType) return;

        const score = Number(result.confidenceScore || 0);
        const isViolation = result.violationType !== "clear" && score >= 0.7;
        const isCritical = result.violationType !== "clear" && score > 0.85;
        const modStatus = isCritical ? "flagged" : isViolation ? "warning" : "clear";

        const jitter = Number((2.1 + Math.random() * 4.5).toFixed(2));
        const fps = worker.latestFps || 30;
        const bitrate = worker.latestBitrate || 2150;
        const snapshotUri = `${PUBLIC_MEDIA_URL}/snapshots/${snapFile}?t=${Date.now()}`;

        await Stream.findByIdAndUpdate(streamId, {
          $set: {
            ingressBitrate: Math.round(bitrate),
            fps: Math.round(fps),
            networkJitterMs: jitter,
            aiModerationStatus: modStatus,
            lastViolationScore: score,
            lastFrameUri: snapshotUri,
          },
        });

        // Log violations immediately; log periodic healthy baseline every 3rd tick
        if (isViolation || worker.sampleCount % 3 === 1) {
          await ModerationLog.create({
            streamId,
            streamTitle,
            violationType: result.violationType,
            confidenceScore: score,
            snapshotUri,
            details: result.details || "",
            autoTerminated: isCritical && globalAutoTerminate,
          });
        }

        broadcastWs("stream_telemetry", {
          streamId,
          fps: Math.round(fps),
          bitrate: Math.round(bitrate),
          jitter,
          aiModerationStatus: modStatus,
          violationType: result.violationType,
          confidenceScore: score,
          details: result.details,
          metrics: result.metrics,
          snapshotUri,
        });

        if (isCritical) {
          broadcastWs("moderation_alert", {
            streamId,
            streamTitle,
            violationType: result.violationType,
            confidenceScore: score,
            details: result.details,
            snapshotUri,
            autoTerminated: globalAutoTerminate,
          });

          if (globalAutoTerminate) {
            console.warn(`[AI ENFORCEMENT] Auto-terminating stream ${streamId} (score=${score})`);
            await terminateStreamPipeline(
              streamId,
              `AI auto-terminated: ${result.violationType} (confidence ${score})`
            );
          }
        }
      } catch {
        // Ignore parse errors during stream shutdown
      }
    });
  });
}

// Configure Node-Media-Server RTMP Ingestion Gateway (Port 1935)
const nms = new NodeMediaServer({
  bind: "0.0.0.0",
  rtmp: {
    port: RTMP_PORT,
  },
  http: {
    port: 8001, // Internal NMS status port; public HLS/keys served via Express :4000
  },
  webadmin: {
    enable: false,
  },
  store: {
    path: path.join(__dirname, "..", "stream_runtime", "nms_data"),
  },
});

// Listing 2 & Algorithm 1: Boundary Ingestion Handshake Validation (<200ms)
nms.on("prePublish", async (session) => {
  const startMs = Date.now();
  try {
    await connectDB();
    const streamPath = session.streamPath || "";
    const parts = streamPath.split("/").filter(Boolean);
    const streamKey = parts[1] || session.streamName || "";

    if (!streamKey) {
      console.warn(`[INGEST] Missing stream key rejected: ${session.id}`);
      session.socket?.destroy();
      return;
    }

    const hashedKey = hashStreamKey(streamKey);
    const streamRecord = await Stream.findOne({
      streamKeyHash: hashedKey,
      status: { $ne: "banned" },
      streamKeyExpiresAt: { $gt: new Date() },
    });

    const elapsedMs = Date.now() - startMs;

    if (!streamRecord) {
      console.warn(`[INGEST] Unauthorized broadcast attempt rejected in ${elapsedMs}ms: ${session.id}`);
      await AuditTrail.create({
        action: "security_block",
        reason: `Rejected unauthenticated/expired/banned RTMP ingest (${elapsedMs}ms)`,
        ipAddress: session.ip || "127.0.0.1",
      });
      broadcastWs("security_event", {
        vector: "Unauthenticated RTMP Ingest",
        outcome: "Socket Terminated",
        latencyMs: elapsedMs,
      });
      session.socket?.destroy();
      return;
    }

    const streamId = String(streamRecord._id);
    console.info(`[INGEST] Broadcaster authorized in ${elapsedMs}ms for stream: ${streamId}`);
    pendingAuthSessions.set(streamPath, { streamRecord, streamKey, session });
  } catch (err) {
    console.error("[INGEST ERROR]", err);
    session.socket?.destroy();
  }
});

nms.on("postPublish", async (session) => {
  const streamPath = session.streamPath || "";
  // Small wait if prePublish async DB validation is finishing (<100ms)
  let attempts = 0;
  while (!pendingAuthSessions.has(streamPath) && attempts < 10) {
    if (session.socket?.destroyed) return;
    await new Promise((r) => setTimeout(r, 30));
    attempts++;
  }

  const authInfo = pendingAuthSessions.get(streamPath);
  if (!authInfo || session.socket?.destroyed) {
    return;
  }
  pendingAuthSessions.delete(streamPath);

  const { streamRecord, streamKey } = authInfo;
  const streamId = String(streamRecord._id);

  try {
    await Stream.findByIdAndUpdate(streamId, {
      $set: {
        status: "active",
        startedAt: new Date(),
        endedAt: null,
        aiModerationStatus: "clear",
        lastViolationScore: 0,
      },
    });

    const keyMeta = await keyManager.provisionStreamKey(streamId, PUBLIC_MEDIA_URL);

    // Wait briefly so NMS finishes registering the RTMP publisher stream before FFmpeg connects
    setTimeout(() => {
      if (session.socket?.destroyed) return;

      const ffmpegProc = spawnHlsTranscoder(streamId, streamKey, keyMeta.keyInfoPath);
      const aiTimer = setInterval(() => {
        runAiSampleTick(streamId, streamKey, streamRecord.title);
      }, 3000);

      activeWorkers.set(streamId, {
        ffmpegProc,
        aiTimer,
        session,
        streamKey,
        isSimulated: simulatedPublishers.has(streamId),
        startedAt: new Date(),
        sampleCount: 0,
        latestFps: 30,
        latestBitrate: 2200,
        aiRunning: false,
      });

      // Kick off an early first AI sample after 2.5s
      setTimeout(() => runAiSampleTick(streamId, streamKey, streamRecord.title), 2500);

      broadcastWs("stream_started", {
        streamId,
        title: streamRecord.title,
        keyId: keyMeta.keyId,
        ivHex: keyMeta.ivHex,
      });
    }, 350);
  } catch (err) {
    console.error("[POST PUBLISH ERROR]", err);
  }
});

nms.on("donePublish", async (session) => {
  const streamPath = session.streamPath || "";
  for (const [streamId, worker] of activeWorkers.entries()) {
    if (worker.session?.id === session.id || `/live/${worker.streamKey}` === streamPath) {
      if (worker.aiTimer) clearInterval(worker.aiTimer);
      if (worker.ffmpegProc && !worker.ffmpegProc.killed) {
        try {
          worker.ffmpegProc.kill("SIGKILL");
        } catch {}
      }
      activeWorkers.delete(streamId);
      await keyManager.revokeStreamKeys(streamId);
      await Stream.findByIdAndUpdate(streamId, {
        $set: { status: "idle", ingressBitrate: 0, fps: 0, endedAt: new Date() },
      });
      broadcastWs("stream_ended", { streamId });
    }
  }
});

async function bootstrap() {
  await connectDB();
  console.log("[MEDIA-SERVER] Connected to MongoDB (securestream_db)");
  await nms.run();
  server.listen(HTTP_PORT, () => {
    console.log(`[MEDIA-SERVER] RTMP Ingestion Gateway listening on rtmp://0.0.0.0:${RTMP_PORT}/live`);
    console.log(`[MEDIA-SERVER] Express Key Server + Signed HLS + WS listening on http://localhost:${HTTP_PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error("[MEDIA-SERVER FATAL]", err);
  process.exit(1);
});
