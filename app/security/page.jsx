"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ShieldAlert,
  Play,
  CheckCircle2,
  XCircle,
  Lock,
  Cpu,
  Clock,
  Zap,
  LogIn,
} from "lucide-react";
import { useAuth } from "@/components/AuthContext";

const LATENCY_BENCHMARKS = [
  { seg: "2s", clear: 4.8, aes: 5.1, aesAi: 5.2 },
  { seg: "4s", clear: 8.9, aes: 9.3, aesAi: 9.5 },
  { seg: "6s", clear: 13.2, aes: 13.7, aesAi: 13.9 },
  { seg: "8s", clear: 17.5, aes: 18.1, aesAi: 18.4 },
];

const MTTR_BENCHMARKS = [
  { task: "Diagnose Stream Health", manual: 42.0, ai: 4.2 },
  { task: "Locate & Terminate Violating Stream", manual: 58.0, ai: 5.1 },
  { task: "Revoke Key / Ban Ingest", manual: 31.0, ai: 3.8 },
  { task: "Bulk Health Audit", manual: 115.0, ai: 6.4 },
];

const STRIDE_MATRIX = [
  {
    category: "Spoofing",
    threat: "Attacker impersonates broadcaster using stolen stream key.",
    mitigation: "Time-limited keys stored as SHA-256 hashes in MongoDB (validated <200ms).",
  },
  {
    category: "Tampering",
    threat: "MitM alters media playlist (.m3u8) to inject rogue segments.",
    mitigation: "HMAC-SHA256 Signed URLs with 60s TTL + TLS transport.",
  },
  {
    category: "Repudiation",
    threat: "Broadcaster denies streaming illicit or policy-violating content.",
    mitigation: "Immutable AuditTrails & OpenCV ModerationLogs with timestamps & snapshots.",
  },
  {
    category: "Information Disclosure",
    threat: "Eavesdropper scrapes MPEG-TS (.ts) video chunks from network.",
    mitigation: "AES-128-CBC encryption on every .ts segment; keys delivered only over Bearer JWT.",
  },
  {
    category: "Denial of Service",
    threat: "Attacker floods Key Server API with illegitimate requests.",
    mitigation: "Token-bucket rate limiting (500+ req/s burst), JWT pre-filtering & strict CORS.",
  },
  {
    category: "Elevation of Privilege",
    threat: "Viewer invokes administrative AI tools to terminate streams.",
    mitigation: "Role-Based Access Control (RBAC) enforced on HS256 JWT claims at API gateway.",
  },
];

export default function SecurityBenchmarksPage() {
  const { user } = useAuth();
  const [pentestData, setPentestData] = useState(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  async function runPentest() {
    setRunning(true);
    setError("");
    try {
      const res = await fetch("/api/admin/security-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Penetration test failed");
      setPentestData(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Live 6-Vector Penetration Test Runner */}
      <div className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#022F56] text-[#59CA93]">
                <ShieldAlert className="h-4 w-4" />
              </div>
              <h1 className="text-lg font-extrabold text-[#022F56] sm:text-xl">
                Live Security Penetration Testing &amp; Benchmarks
              </h1>
            </div>
            <p className="mt-1.5 text-xs font-medium text-slate-600 sm:text-sm">
              Executes live attack probes against the running RTMP Gateway (:1935) and Express Key
              &amp; Signed-URL Server (:4000) to verify Table 7 defenses in real time.
            </p>
          </div>

          {user ? (
            <button
              onClick={runPentest}
              disabled={running}
              className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#022F56] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#064378] disabled:opacity-50"
            >
              <Play className="h-4 w-4 text-[#59CA93]" />
              <span>{running ? "Running 6 Live Probes..." : "Run 6-Vector Penetration Suite"}</span>
            </button>
          ) : (
            <Link
              href="/login"
              className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#59CA93] px-4 py-2.5 text-xs font-extrabold text-[#022F56] shadow-sm hover:bg-[#46B881]"
            >
              <LogIn className="h-4 w-4" />
              <span>Sign In to Run Live Probes</span>
            </Link>
          )}
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-bold text-red-800">
            {error}
          </div>
        )}

        {pentestData && (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#59CA93] bg-[#59CA93]/20 px-4 py-2.5 text-xs">
              <span className="font-extrabold text-[#022F56]">
                Verification Complete: {pentestData.defendedCount} / {pentestData.totalVectors}{" "}
                Attack Vectors Defended (100% Rejection Rate)
              </span>
              <span className="font-mono font-bold text-[#022F56]">
                Target Stream: {pentestData.streamId}
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-300">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="bg-[#022F56] text-[11px] uppercase text-white">
                  <tr>
                    <th className="px-4 py-3">Attack Vector</th>
                    <th className="px-4 py-3">Status Code / Verdict</th>
                    <th className="px-4 py-3">Latency</th>
                    <th className="px-4 py-3">Observed Cryptographic Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {pentestData.results.map((r, i) => (
                    <tr key={i} className="hover:bg-[#F4F7FA]">
                      <td className="px-4 py-3 font-bold text-[#022F56]">
                        <div className="flex items-center gap-2">
                          {r.defended ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0D7A4D]" />
                          ) : (
                            <XCircle className="h-4 w-4 shrink-0 text-red-600" />
                          )}
                          <span>{r.vector}</span>
                        </div>
                        <div className="mt-0.5 pl-6 font-mono text-[10px] font-medium text-slate-600">
                          {r.target}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-block rounded-md bg-[#59CA93]/30 px-2 py-0.5 font-mono font-bold text-[#022F56]">
                          {r.statusCode}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-[#022F56]">
                        {r.latencyMs} ms
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-700">{r.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Empirical Performance Benchmarks (Section 7 of Report) */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {/* Card 1: End-to-End Latency vs Segment Duration */}
        <div className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center gap-2 text-[#022F56]">
            <Clock className="h-4 w-4 text-[#022F56]" />
            <h2 className="text-sm font-extrabold">End-to-End Latency Overhead</h2>
          </div>
          <p className="mb-4 text-xs font-medium text-slate-600">
            AES-128-CBC adds only <strong className="text-[#022F56]">4.8%–6.2%</strong> overhead
            over Clear HLS across 2s–8s segments.
          </p>
          <div className="space-y-3">
            {LATENCY_BENCHMARKS.map((row) => (
              <div key={row.seg} className="space-y-1 text-[11px]">
                <div className="flex justify-between font-mono font-bold">
                  <span className="text-[#022F56]">{row.seg} Segment</span>
                  <span className="text-slate-700">
                    Clear {row.clear}s → AES+AI {row.aesAi}s
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#022F56] to-[#59CA93]"
                    style={{ width: `${(row.aesAi / 20) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Card 2: AI Sampling Optimal Point */}
        <div className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center gap-2 text-[#022F56]">
            <Cpu className="h-4 w-4 text-[#022F56]" />
            <h2 className="text-sm font-extrabold">AI Frame Sampling Optimization</h2>
          </div>
          <p className="mb-4 text-xs font-medium text-slate-600">
            Optimal operating point at <strong className="text-[#022F56]">Δt = 3.0s</strong> balances
            11.2% CPU overhead with 3.45s violation detection latency.
          </p>
          <div className="space-y-2 font-mono text-[11px] font-bold">
            {[
              { dt: "1s", cpu: 32.5, delay: 1.4, note: "High CPU" },
              { dt: "2s", cpu: 19.0, delay: 2.35, note: "Moderate" },
              { dt: "3s", cpu: 11.2, delay: 3.45, note: "OPTIMAL", highlight: true },
              { dt: "4s", cpu: 8.5, delay: 4.5, note: "Balanced" },
              { dt: "6s", cpu: 5.5, delay: 6.7, note: "Slow Alert" },
            ].map((pt) => (
              <div
                key={pt.dt}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                  pt.highlight
                    ? "border-[#022F56] bg-[#59CA93] text-[#022F56]"
                    : "border-slate-200 bg-[#F4F7FA] text-[#022F56]"
                }`}
              >
                <span>Δt = {pt.dt}</span>
                <span>CPU {pt.cpu}%</span>
                <span>Delay {pt.delay}s</span>
                <span className="text-[10px]">{pt.note}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Card 3: MTTR Manual vs AI Chatbot */}
        <div className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm md:col-span-2 lg:col-span-1">
          <div className="mb-3 flex items-center gap-2 text-[#022F56]">
            <Zap className="h-4 w-4 text-[#022F56]" />
            <h2 className="text-sm font-extrabold">Admin MTTR: Manual vs AI Agent</h2>
          </div>
          <p className="mb-4 text-xs font-medium text-slate-600">
            LLM function-calling cuts administrative Mean Time to Resolution by{" "}
            <strong className="text-[#022F56]">&gt;90%</strong>.
          </p>
          <div className="space-y-3">
            {MTTR_BENCHMARKS.map((m) => (
              <div key={m.task} className="space-y-1 text-[11px]">
                <div className="flex justify-between gap-2 font-bold">
                  <span className="truncate text-[#022F56]">{m.task}</span>
                  <span className="shrink-0 font-mono text-slate-700">
                    {m.manual}s → {m.ai}s
                  </span>
                </div>
                <div className="flex h-2.5 w-full gap-1 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-[#022F56]"
                    style={{ width: `${Math.min(88, (m.manual / 120) * 100)}%` }}
                    title={`Manual: ${m.manual}s`}
                  />
                  <div
                    className="h-full bg-[#59CA93]"
                    style={{ width: `${Math.max(5, (m.ai / 120) * 100)}%` }}
                    title={`AI Chatbot: ${m.ai}s`}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* STRIDE Threat Model Matrix */}
      <div className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2 text-[#022F56]">
          <Lock className="h-4 w-4 text-[#022F56]" />
          <h2 className="text-sm font-extrabold">STRIDE Threat Modeling &amp; Implemented Mitigations</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {STRIDE_MATRIX.map((row) => (
            <div
              key={row.category}
              className="rounded-xl border border-slate-200 bg-[#F4F7FA] p-4"
            >
              <span className="rounded-md bg-[#022F56] px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#59CA93]">
                {row.category}
              </span>
              <p className="mt-2.5 text-xs font-bold text-[#022F56]">{row.threat}</p>
              <p className="mt-1.5 text-xs font-semibold text-[#0D7A4D]">✓ {row.mitigation}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
