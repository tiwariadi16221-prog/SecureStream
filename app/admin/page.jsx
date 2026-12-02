"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import {
  LayoutGrid,
  Bot,
  Send,
  AlertTriangle,
  ShieldCheck,
  KeyRound,
  PowerOff,
  Activity,
  Terminal,
  RefreshCw,
  Cpu,
  LogIn,
} from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import HlsPlayer from "@/components/HlsPlayer";

const QUICK_PROMPTS = [
  "List all active streams",
  "Bulk health audit across all streams",
  "Check flagged stream health",
  "Revoke key on active stream",
  "Terminate violating stream",
];

export default function AdminDashboardPage() {
  const { user, token } = useAuth();
  const [overview, setOverview] = useState({
    streams: [],
    moderationLogs: [],
    auditTrails: [],
    keyVault: [],
    mediaStats: null,
  });
  const [playbacks, setPlaybacks] = useState({});
  const [autoTerminate, setAutoTerminate] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [liveAlerts, setLiveAlerts] = useState([]);
  const [activeTab, setActiveTab] = useState("moderation");
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      text: "SecureStream Agentic Governance Assistant online. Registered tools: get_active_streams, check_stream_health, terminate_stream, revoke_key. Ask me to inspect telemetry or intervene on a broadcast.",
      toolTrace: [],
      mttrMs: null,
    },
  ]);
  const chatEndRef = useRef(null);

  const fetchOverview = useCallback(async () => {
    if (!user || user.role !== "admin") return;
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setOverview(data);
      if (typeof data.mediaStats?.autoTerminate === "boolean") {
        setAutoTerminate(data.mediaStats.autoTerminate);
      }

      const activeStreams = (data.streams || []).filter((s) => s.status === "active");
      const nextPlaybacks = {};
      await Promise.all(
        activeStreams.map(async (s) => {
          try {
            const pRes = await fetch(`/api/streams/${s._id}/playback`, { cache: "no-store" });
            if (pRes.ok) {
              nextPlaybacks[s._id] = await pRes.json();
            }
          } catch {}
        })
      );
      setPlaybacks(nextPlaybacks);
    } catch {}
  }, [user]);

  useEffect(() => {
    fetchOverview();
    const timer = setInterval(fetchOverview, 5000);
    return () => clearInterval(timer);
  }, [fetchOverview]);

  useEffect(() => {
    if (!user || user.role !== "admin" || typeof window === "undefined") return;
    const wsUrl = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:4000";
    // Avoid browser Mixed-Content errors when deployed over HTTPS without a wss:// media server
    if (window.location.protocol === "https:" && wsUrl.startsWith("ws://")) {
      return;
    }
    let ws;
    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => setWsConnected(false);
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === "moderation_alert") {
            setLiveAlerts((prev) => [msg.payload, ...prev.slice(0, 4)]);
            fetchOverview();
          } else if (
            msg.type === "stream_started" ||
            msg.type === "stream_terminated" ||
            msg.type === "key_rotated" ||
            msg.type === "stream_ended"
          ) {
            fetchOverview();
          } else if (msg.type === "stream_telemetry") {
            const t = msg.payload;
            setOverview((prev) => ({
              ...prev,
              streams: prev.streams.map((s) =>
                s._id === t.streamId
                  ? {
                      ...s,
                      fps: t.fps,
                      ingressBitrate: t.bitrate,
                      networkJitterMs: t.jitter,
                      aiModerationStatus: t.aiModerationStatus,
                      lastViolationScore: t.confidenceScore,
                      lastFrameUri: t.snapshotUri,
                    }
                  : s
              ),
            }));
          }
        } catch {}
      };
    } catch {}

    return () => {
      if (ws) ws.close();
    };
  }, [user, fetchOverview]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function toggleAutoTerminate() {
    const next = !autoTerminate;
    setAutoTerminate(next);
    await fetch("/api/admin/overview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ autoTerminate: next }),
    });
  }

  async function handleStreamAction(streamId, action) {
    const reason =
      action === "terminate"
        ? "Manual Admin Grid termination"
        : action === "revoke_key"
        ? "Manual AES-128 key rotation from Admin Grid"
        : "Admin reset";
    await fetch(`/api/admin/streams/${streamId}/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, reason }),
    });
    fetchOverview();
  }

  async function sendChat(promptText) {
    const q = (promptText ?? chatInput).trim();
    if (!q || chatBusy) return;
    if (!promptText) setChatInput("");

    setMessages((prev) => [...prev, { role: "user", text: q }]);
    setChatBusy(true);
    try {
      const res = await fetch("/api/admin/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: q }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Assistant error");
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: data.reply,
          toolTrace: data.toolTrace || [],
          mttrMs: data.mttrMs,
          engine: data.engine,
        },
      ]);
      fetchOverview();
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: `Error: ${err.message}`, toolTrace: [] },
      ]);
    } finally {
      setChatBusy(false);
    }
  }

  if (!user || user.role !== "admin") {
    return (
      <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-slate-300 bg-white p-8 text-center shadow-md">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#022F56] text-[#59CA93]">
          <LayoutGrid className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-extrabold text-[#022F56]">
          Admin Command Grid (RBAC Protected)
        </h1>
        <p className="mt-2 text-xs font-medium text-slate-600">
          {user
            ? `Signed in as ${user.email} (${user.role}). Role-Based Access Control restricts Multi-Stream Governance & Agentic AI Tools to admin accounts.`
            : "Please sign in with an Admin account (admin@securestream.io / Admin@123) to access the Admin Grid."}
        </p>
        <Link
          href="/login"
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#022F56] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#064378]"
        >
          <LogIn className="h-4 w-4 text-[#59CA93]" />
          <span>Sign In as Admin</span>
        </Link>
      </div>
    );
  }

  const activeStreams = overview.streams.filter((s) => s.status === "active");
  const flaggedStreams = overview.streams.filter((s) => s.aiModerationStatus === "flagged");

  return (
    <div className="space-y-5">
      {/* Top Status & Controls Bar */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-extrabold text-[#022F56] sm:text-xl">
              Synchronized Multi-Stream Admin Grid
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                wsConnected
                  ? "bg-[#59CA93] text-[#022F56]"
                  : "bg-amber-100 text-amber-900"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  wsConnected ? "animate-pulse bg-[#022F56]" : "bg-amber-600"
                }`}
              />
              {wsConnected ? "WS TELEMETRY LIVE" : "POLLING"}
            </span>
          </div>
          <p className="mt-1 text-xs font-medium text-slate-600">
            Active Streams: <strong className="text-[#022F56]">{activeStreams.length}</strong> · AI Flagged:{" "}
            <strong className={flaggedStreams.length ? "text-red-700" : "text-emerald-700"}>
              {flaggedStreams.length}
            </strong>{" "}
            · Media RAM:{" "}
            <strong className="text-[#022F56]">{overview.mediaStats?.memUsageMb || "--"} MB</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={toggleAutoTerminate}
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              autoTerminate
                ? "border-red-600 bg-red-600 text-white shadow-sm"
                : "border-[#022F56]/25 bg-[#F4F7FA] text-[#022F56] hover:bg-[#59CA93]/20"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>Auto-Terminate (&gt;0.85): {autoTerminate ? "ON" : "OFF"}</span>
          </button>

          <button
            onClick={fetchOverview}
            className="flex items-center gap-1.5 rounded-xl bg-[#022F56] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#064378]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#59CA93]" />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* Live Critical AI Alert Banner */}
      {liveAlerts.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-red-400 bg-red-50 px-4 py-3 text-xs text-red-900 shadow-sm">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
            <span className="font-medium">
              <strong className="font-extrabold">AI POLICY ALERT:</strong> {liveAlerts[0].streamTitle}{" "}
              flagged for{" "}
              <code className="rounded bg-red-200 px-1.5 py-0.5 font-mono font-bold text-red-900">
                {liveAlerts[0].violationType}
              </code>{" "}
              (confidence: <strong>{liveAlerts[0].confidenceScore}</strong>)
            </span>
          </div>
          <button
            onClick={() => sendChat(`Terminate stream ${liveAlerts[0].streamId} due to AI alert`)}
            className="rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-red-700"
          >
            Terminate via AI Agent
          </button>
        </div>
      )}

      {/* Main 12-Col Split: Grid + Logs (7 cols) | Agentic AI Chatbot (5 cols) */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left: Multi-Stream Grid + Telemetry Tables */}
        <div className="space-y-6 xl:col-span-7">
          <div className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-[#022F56]">
                Concurrent Encrypted Broadcast Tiles (hls.js)
              </h2>
              <span className="rounded-md bg-[#F4F7FA] px-2 py-0.5 font-mono text-[11px] font-bold text-[#022F56]">
                Δt = 3.0s OpenCV Sampling
              </span>
            </div>

            {activeStreams.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed border-slate-300 bg-[#F4F7FA] p-8 text-center">
                <Activity className="mx-auto mb-2 h-8 w-8 text-[#022F56]" />
                <p className="text-sm font-extrabold text-[#022F56]">No active live streams</p>
                <p className="mt-1 text-xs font-medium text-slate-600">
                  Launch a broadcast in Broadcaster Studio to inspect live encrypted feeds in the
                  multi-stream grid.
                </p>
                <Link
                  href="/broadcaster"
                  className="mt-4 inline-block rounded-xl bg-[#59CA93] px-4 py-2 text-xs font-extrabold text-[#022F56] shadow-sm hover:bg-[#46B881]"
                >
                  Open Broadcaster Studio
                </Link>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {activeStreams.map((s) => {
                  const pb = playbacks[s._id];
                  const isFlagged = s.aiModerationStatus === "flagged";
                  return (
                    <div
                      key={s._id}
                      className={`rounded-xl border-2 p-3 ${
                        isFlagged
                          ? "border-red-500 bg-red-50"
                          : "border-slate-200 bg-[#F4F7FA]"
                      }`}
                    >
                      {pb ? (
                        <HlsPlayer
                          manifestUrl={pb.signedManifestUrl}
                          jwtToken={pb.viewerJwt || token}
                          muted
                          compact
                        />
                      ) : (
                        <div className="flex aspect-video items-center justify-center rounded-lg bg-[#022F56] text-xs font-semibold text-white">
                          Signing playback URL...
                        </div>
                      )}

                      <div className="mt-3 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-xs font-extrabold text-[#022F56]">
                            {s.title}
                          </h3>
                          <p className="font-mono text-[10px] font-semibold text-slate-600">
                            {s.ingressBitrate} kbps · {s.fps} FPS · {s.networkJitterMs} ms jitter
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase ${
                            isFlagged
                              ? "bg-red-600 text-white"
                              : s.aiModerationStatus === "warning"
                              ? "bg-amber-300 text-amber-950"
                              : "bg-[#59CA93] text-[#022F56]"
                          }`}
                        >
                          AI: {s.aiModerationStatus} ({s.lastViolationScore})
                        </span>
                      </div>

                      <div className="mt-3 flex items-center gap-2">
                        <button
                          onClick={() => handleStreamAction(s._id, "revoke_key")}
                          className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-amber-400 bg-amber-100 py-1.5 text-[11px] font-bold text-amber-950 hover:bg-amber-200"
                        >
                          <KeyRound className="h-3 w-3" />
                          <span>Rotate AES Key</span>
                        </button>
                        <button
                          onClick={() => handleStreamAction(s._id, "terminate")}
                          className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-red-600 py-1.5 text-[11px] font-bold text-white hover:bg-red-700"
                        >
                          <PowerOff className="h-3 w-3" />
                          <span>Terminate</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Telemetry & Governance Database Tabs */}
          <div className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
              {[
                { id: "moderation", label: `AI ModerationLogs (${overview.moderationLogs.length})` },
                { id: "keyvault", label: `KeyVault (${overview.keyVault.length})` },
                { id: "audit", label: `AuditTrails (${overview.auditTrails.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    activeTab === t.id
                      ? "bg-[#022F56] text-white"
                      : "bg-[#F4F7FA] text-[#022F56] hover:bg-[#59CA93]/25"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="max-h-72 space-y-2 overflow-y-auto text-xs">
              {activeTab === "moderation" &&
                overview.moderationLogs.map((log) => (
                  <div
                    key={log._id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#F4F7FA] p-2.5"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {log.snapshotUri ? (
                        <img
                          src={log.snapshotUri}
                          alt="AI frame"
                          className="h-10 w-16 shrink-0 rounded border border-slate-300 object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-16 shrink-0 items-center justify-center rounded border border-slate-300 bg-white font-mono text-[9px] font-bold text-slate-500">
                          NO IMG
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-extrabold uppercase ${
                              log.violationType === "clear"
                                ? "bg-[#59CA93] text-[#022F56]"
                                : "bg-red-600 text-white"
                            }`}
                          >
                            {log.violationType} ({log.confidenceScore})
                          </span>
                          <span className="truncate font-bold text-[#022F56]">
                            {log.streamTitle || log.streamId}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] font-medium text-slate-700">
                          {log.details}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-500">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}

              {activeTab === "keyvault" &&
                overview.keyVault.map((k) => (
                  <div
                    key={k._id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#F4F7FA] p-2.5 font-mono text-[11px]"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-[#022F56]">{k.keyId}</span>
                      <span className="ml-2 font-semibold text-slate-600">
                        Rot #{k.rotationIndex}
                      </span>
                      <div className="truncate text-[10px] text-slate-600">
                        IV: 0x{k.ivHex} · Cipher: {k.aesKeyCiphertextPreview}
                      </div>
                    </div>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-extrabold ${
                        k.revoked
                          ? "bg-red-100 text-red-800"
                          : "bg-[#59CA93] text-[#022F56]"
                      }`}
                    >
                      {k.revoked ? "REVOKED" : "ACTIVE"}
                    </span>
                  </div>
                ))}

              {activeTab === "audit" &&
                overview.auditTrails.map((a) => (
                  <div
                    key={a._id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#F4F7FA] p-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-[#022F56] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#59CA93]">
                          {a.action}
                        </span>
                        <span className="text-[11px] font-semibold text-[#022F56]">
                          {a.adminEmail}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-slate-700">
                        {a.reason}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-500">
                      {new Date(a.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>

        {/* Right: Agentic AI Governance Assistant */}
        <div className="flex h-[540px] flex-col rounded-2xl border border-slate-300 bg-white shadow-md sm:h-[640px] xl:col-span-5 xl:h-[700px]">
          <div className="flex items-center justify-between rounded-t-2xl bg-[#022F56] px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#59CA93] text-[#022F56]">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-white">Agentic Admin AI Assistant</h2>
                <p className="text-[11px] font-medium text-[#59CA93]">
                  Gemini Function Calling · MTTR &lt; 5s Governance
                </p>
              </div>
            </div>
            <ShieldCheck className="h-4 w-4 text-[#59CA93]" />
          </div>

          {/* Quick Prompt Chips */}
          <div className="flex flex-wrap gap-1.5 border-b border-slate-200 bg-[#F4F7FA] px-3 py-2.5 sm:px-4">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                onClick={() => sendChat(qp)}
                disabled={chatBusy}
                className="rounded-full border border-[#022F56]/25 bg-white px-2.5 py-1 text-[11px] font-bold text-[#022F56] transition hover:border-[#022F56] hover:bg-[#59CA93]/25"
              >
                {qp}
              </button>
            ))}
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-white p-4">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-xl p-3 text-xs font-medium leading-relaxed ${
                  m.role === "user"
                    ? "ml-6 bg-[#022F56] text-white sm:ml-10"
                    : "mr-4 border border-slate-200 bg-[#F4F7FA] text-[#022F56] sm:mr-6"
                }`}
              >
                <div className="whitespace-pre-wrap">{m.text}</div>

                {m.toolTrace && m.toolTrace.length > 0 && (
                  <div className="mt-2.5 space-y-1.5 border-t border-slate-300 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] font-extrabold text-[#022F56]">
                      <span className="flex items-center gap-1">
                        <Terminal className="h-3 w-3 text-[#022F56]" />
                        TOOL CALLS EXECUTED ({m.toolTrace.length})
                      </span>
                      <div className="flex items-center gap-2">
                        {m.engine && (
                          <span className="rounded bg-[#59CA93] px-1.5 py-0.5 text-[#022F56]">
                            {m.engine}
                          </span>
                        )}
                        {m.mttrMs !== null && m.mttrMs !== undefined && (
                          <span>MTTR: {(m.mttrMs / 1000).toFixed(2)}s</span>
                        )}
                      </div>
                    </div>
                    {m.toolTrace.map((t, ti) => (
                      <div
                        key={ti}
                        className="rounded-lg bg-[#022F56] p-2 font-mono text-[10px] text-white"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-bold text-[#59CA93] break-all">
                            {t.tool}({JSON.stringify(t.args)})
                          </span>
                          <span className="text-slate-300">{t.durationMs}ms</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendChat();
            }}
            className="flex items-center gap-2 rounded-b-2xl border-t border-slate-200 bg-[#F4F7FA] p-3"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Ask AI agent: e.g., Diagnose stream health or terminate flagged stream..."
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#022F56] outline-none focus:border-[#022F56]"
            />
            <button
              type="submit"
              disabled={chatBusy}
              className="flex items-center gap-1.5 rounded-xl bg-[#022F56] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#064378] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5 text-[#59CA93]" />
              <span>{chatBusy ? "..." : "Run"}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
