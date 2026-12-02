import { NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/auth";
import { TOOL_DECLARATIONS, executeAdminTool } from "@/lib/agentTools";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

async function callGeminiWithFallback(apiKey, contents) {
  const preferred = (process.env.GEMINI_MODEL || "gemini-3.5-flash").trim();
  const candidates = Array.from(
    new Set([preferred, "gemini-3.5-flash", "gemini-3.8-flash", "gemini-flash-latest"])
  );

  let lastErr = null;
  for (const model of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents,
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.candidates?.[0]?.content) {
      return { model, candidate: data.candidates[0].content };
    }
    lastErr = new Error(data?.error?.message || `Gemini HTTP ${res.status} on ${model}`);
  }
  throw lastErr || new Error("No Gemini model available");
}

async function runGeminiAgent(prompt, adminUser) {
  const apiKey = process.env.GEMINI_API_KEY.trim();

  const contents = [
    {
      role: "user",
      parts: [
        {
          text:
            "You are the SecureStream Agentic Administrative Assistant. Use the provided tools to inspect live streams, diagnose health, terminate violating broadcasts, or revoke/rotate AES-128 keys. Be concise and factual.\n\nAdmin request: " +
            prompt,
        },
      ],
    },
  ];

  const toolTrace = [];
  let usedModel = process.env.GEMINI_MODEL || "gemini-3.5-flash";

  for (let step = 0; step < 4; step++) {
    const { model, candidate } = await callGeminiWithFallback(apiKey, contents);
    usedModel = model;
    contents.push(candidate);

    const fnCalls = (candidate.parts || []).filter((p) => p.functionCall);
    if (fnCalls.length === 0) {
      const text = (candidate.parts || []).map((p) => p.text || "").join("\n").trim();
      return { reply: text || "Completed.", toolTrace, engine: `Gemini (${usedModel}) Tool-Calling` };
    }

    const responseParts = [];
    for (const part of fnCalls) {
      const { name, args } = part.functionCall;
      const t0 = Date.now();
      const result = await executeAdminTool(name, args, adminUser);
      toolTrace.push({
        tool: name,
        args: args || {},
        result,
        durationMs: Date.now() - t0,
      });
      responseParts.push({
        functionResponse: {
          name,
          response: { result },
        },
      });
    }
    contents.push({ role: "user", parts: responseParts });
  }

  return {
    reply: "Executed requested administrative operations.",
    toolTrace,
    engine: `Gemini (${usedModel}) Tool-Calling`,
  };
}

async function runBuiltinAgenticOrchestrator(prompt, adminUser) {
  const q = prompt.toLowerCase();
  const toolTrace = [];

  async function callTool(name, args = {}) {
    const t0 = Date.now();
    const result = await executeAdminTool(name, args, adminUser);
    toolTrace.push({
      tool: name,
      args,
      result,
      durationMs: Date.now() - t0,
    });
    return result;
  }

  // Always start by discovering current streams if an ID isn't explicitly pasted
  const idMatch = prompt.match(/\b([a-fA-F0-9]{24})\b/);
  let targetId = idMatch ? idMatch[1] : null;

  const isTerminate = /\b(terminate|kill|stop|ban|shut\s*down|drop)\b/.test(q);
  const isRevokeKey = /\b(revoke|rotate|freeze|rekey|reset\s*key)\b/.test(q);
  const isHealth = /\b(health|diagnose|inspect|telemetry|fps|bitrate|jitter|violation|log|flagged|audit)\b/.test(q);
  const isList = /\b(list|show|active|streams|status|all|overview)\b/.test(q);

  const overview = await callTool("get_active_streams", { onlyActive: false });
  const streams = overview.streams || [];

  // Choose target intelligently if user didn't paste an ObjectId
  if (!targetId && streams.length > 0) {
    const byTitle = streams.find((s) => q.includes(s.title.toLowerCase().slice(0, 12)));
    const flagged = streams.find((s) => s.aiModerationStatus === "flagged" && s.status === "active");
    const active = streams.find((s) => s.status === "active");
    const chosen = byTitle || flagged || active || streams[0];
    targetId = chosen?.id;
  }

  const lines = [];

  if (isTerminate) {
    if (!targetId) {
      return {
        reply: "No target stream found to terminate.",
        toolTrace,
        engine: "SecureStream Agentic Orchestrator",
      };
    }
    const reason = q.includes("violat") || q.includes("ai")
      ? "Terminated via Admin AI Chatbot due to policy/AI alert"
      : "Terminated via Admin AI Chatbot command";
    const termRes = await callTool("terminate_stream", { id: targetId, reason });
    lines.push(
      `Terminated stream **${termRes.title || targetId}** (\`${targetId}\`). RTMP ingest socket closed, HLS manifest dropped, and AES-128 keys revoked.`
    );
  } else if (isRevokeKey) {
    if (!targetId) {
      return {
        reply: "No target stream found for key revocation.",
        toolTrace,
        engine: "SecureStream Agentic Orchestrator",
      };
    }
    const keyRes = await callTool("revoke_key", {
      id: targetId,
      reason: "Cryptographic key rotation requested via Admin AI Chatbot",
    });
    lines.push(
      `Rotated AES-128-CBC key for **${keyRes.title || targetId}** to rotation index **#${keyRes.rotationIndex}** (\`${keyRes.newKeyId}\`). Previous client keys invalidated immediately.`
    );
  } else if (isHealth) {
    // Bulk health audit if requested or inspect target stream
    const toCheck = q.includes("bulk") || q.includes("all")
      ? streams.slice(0, 4)
      : targetId
      ? [{ id: targetId }]
      : [];

    if (toCheck.length === 0) {
      lines.push("No streams found in database to diagnose.");
    } else {
      for (const item of toCheck) {
        const h = await callTool("check_stream_health", { id: item.id });
        if (!h.error) {
          const t = h.telemetry;
          lines.push(
            `• **${h.title}** (\`${h.id}\`) — Status: \`${h.status}\`, Bitrate: \`${t.ingressBitrateKbps} kbps\`, FPS: \`${t.fps}\`, Jitter: \`${t.networkJitterMs} ms\`, AI Moderation: \`${t.aiModerationStatus}\` (score: ${t.lastViolationScore})`
          );
        }
      }
    }
  } else if (isList || true) {
    lines.push(
      `Found **${overview.total}** streams (**${overview.activeCount}** live, **${overview.flaggedCount}** AI-flagged):`
    );
    for (const s of streams) {
      lines.push(
        `• **${s.title}** (\`${s.id}\`) — \`${s.status.toUpperCase()}\` | ${s.ingressBitrate} kbps @ ${s.fps} FPS | AI: \`${s.aiModerationStatus}\` (${s.lastViolationScore})`
      );
    }
    if (streams.some((s) => s.aiModerationStatus === "flagged" && s.status === "active")) {
      lines.push(
        `\nTip: Say **"terminate flagged stream"** or **"revoke key"** to execute immediate remediation.`
      );
    }
  }

  return {
    reply: lines.join("\n"),
    toolTrace,
    engine: "SecureStream Agentic Tool-Calling Engine",
  };
}

export async function POST(req) {
  const start = Date.now();
  try {
    const auth = await getAuthUserFromRequest(req);
    if (!auth) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (auth.role !== "admin") {
      return NextResponse.json(
        { error: "RBAC Denied: Only admins can invoke Agentic Governance tools." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const prompt = String(body?.prompt || "").trim();
    if (!prompt) {
      return NextResponse.json({ error: "Prompt is required." }, { status: 400 });
    }

    const adminUser = { userId: auth.userId, email: auth.email };
    let result;
    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
      try {
        result = await runGeminiAgent(prompt, adminUser);
      } catch (e) {
        console.warn("[GEMINI FALLBACK]", e.message);
        result = await runBuiltinAgenticOrchestrator(prompt, adminUser);
      }
    } else {
      result = await runBuiltinAgenticOrchestrator(prompt, adminUser);
    }

    return NextResponse.json({
      ...result,
      mttrMs: Date.now() - start,
    });
  } catch (err) {
    console.error("[ADMIN ASSISTANT ERROR]", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
