"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  Radio,
  KeyRound,
  Play,
  Square,
  Copy,
  Check,
  Plus,
  RefreshCw,
  AlertTriangle,
  ShieldCheck,
  LogIn,
} from "lucide-react";
import { useAuth } from "@/components/AuthContext";

export default function BroadcasterStudioPage() {
  const { user } = useAuth();
  const [streams, setStreams] = useState([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Live Broadcast");
  const [description, setDescription] = useState("");
  const [revealedKeys, setRevealedKeys] = useState({});
  const [copiedId, setCopiedId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const fetchStreams = useCallback(async () => {
    try {
      const res = await fetch("/api/streams", { cache: "no-store" });
      const data = await res.json();
      setStreams(data.streams || []);
    } catch {}
  }, []);

  useEffect(() => {
    fetchStreams();
    const t = setInterval(fetchStreams, 4000);
    return () => clearInterval(t);
  }, [fetchStreams]);

  async function handleCreateStream(e) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/streams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, category, description }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create stream");

      setRevealedKeys((prev) => ({
        ...prev,
        [data.stream._id]: data.rawStreamKey,
      }));
      setTitle("");
      setDescription("");
      setStatusMsg(`Provisioned SHA-256 stream key for "${data.stream.title}".`);
      fetchStreams();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleRotateKey(streamId) {
    setBusyId(streamId);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/streams/${streamId}/rotate-stream-key`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to rotate key");
      setRevealedKeys((prev) => ({ ...prev, [streamId]: data.rawStreamKey }));
      setStatusMsg("New time-limited RTMP stream key generated and hashed in MongoDB.");
      fetchStreams();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusyId("");
    }
  }

  async function handleSimulate(streamId, action, profile = "normal") {
    setBusyId(streamId);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch(`/api/streams/${streamId}/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, profile }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Simulation failed");

      if (action === "start") {
        setRevealedKeys((prev) => ({ ...prev, [streamId]: data.rawStreamKey }));
        setStatusMsg(
          `Started real FFmpeg -> RTMP (${profile}) pipeline! Open Viewer Portal or Admin Grid in ~3s.`
        );
      } else {
        setStatusMsg("Stopped broadcast and purged volatile AES-128 keys.");
      }
      setTimeout(fetchStreams, 1200);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusyId("");
    }
  }

  function copyText(id, text) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(""), 1800);
  }

  if (!user) {
    return (
      <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-slate-300 bg-white p-8 text-center shadow-md">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#022F56] text-[#59CA93]">
          <Radio className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-extrabold text-[#022F56]">Broadcaster Studio Sign-In</h1>
        <p className="mt-2 text-xs font-medium text-slate-600">
          Sign in as a <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[#022F56]">broadcaster</code> or{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[#022F56]">admin</code> to provision RTMP stream keys and launch encrypted live broadcasts.
        </p>
        <Link
          href="/login"
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#022F56] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#064378]"
        >
          <LogIn className="h-4 w-4 text-[#59CA93]" />
          <span>Sign In</span>
        </Link>
      </div>
    );
  }

  if (!["broadcaster", "admin"].includes(user.role)) {
    return (
      <div className="mx-auto mt-10 max-w-lg rounded-2xl border-2 border-amber-400 bg-white p-8 text-center shadow-md">
        <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-amber-600" />
        <h1 className="text-lg font-extrabold text-[#022F56]">Broadcaster Role Required</h1>
        <p className="mt-2 text-xs font-medium text-slate-700">
          You are signed in as <span className="font-mono font-bold text-[#022F56]">{user.email}</span> ({user.role}).
          Switch to <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[#022F56]">broadcaster@securestream.io</code> or{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[#022F56]">admin@securestream.io</code> to manage RTMP ingest keys.
        </p>
        <Link
          href="/login"
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#022F56] px-5 py-2.5 text-xs font-bold text-white"
        >
          Switch Account
        </Link>
      </div>
    );
  }

  const rtmpBase = process.env.NEXT_PUBLIC_RTMP_URL || "rtmp://localhost:1935/live";

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-300 bg-white p-5 shadow-sm md:flex-row md:items-center">
        <div>
          <h1 className="text-xl font-extrabold text-[#022F56] sm:text-2xl">
            Broadcaster Ingestion Studio
          </h1>
          <p className="mt-1 text-xs font-medium text-slate-600 sm:text-sm">
            Generate SHA-256 authenticated RTMP keys for OBS Studio, or launch a 1-click real
            FFmpeg-to-RTMP live broadcast to demonstrate AES-128 HLS &amp; OpenCV moderation.
          </p>
        </div>
        <div className="rounded-xl bg-[#022F56] px-4 py-2.5 font-mono text-xs font-bold text-[#59CA93] shadow-sm break-all">
          RTMP Server: {rtmpBase}
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-[#59CA93] bg-[#59CA93]/20 px-4 py-3 text-xs font-bold text-[#022F56]">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-bold text-red-800">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Provision New Channel */}
        <div className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm lg:col-span-4">
          <div className="mb-4 flex items-center gap-2 text-[#022F56]">
            <Plus className="h-4 w-4 text-[#022F56]" />
            <h2 className="text-sm font-extrabold">Provision New Broadcast Channel</h2>
          </div>

          <form onSubmit={handleCreateStream} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#022F56]">Stream Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Live Cryptography Lecture"
                className="w-full rounded-xl border border-slate-300 bg-[#F4F7FA] px-3 py-2 text-sm font-medium text-[#022F56] outline-none focus:border-[#022F56] focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#022F56]">Category</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-[#F4F7FA] px-3 py-2 text-sm font-medium text-[#022F56] outline-none focus:border-[#022F56] focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#022F56]">Description</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="AES-128 encrypted live feed..."
                className="w-full rounded-xl border border-slate-300 bg-[#F4F7FA] px-3 py-2 text-sm font-medium text-[#022F56] outline-none focus:border-[#022F56] focus:bg-white"
              />
            </div>

            <button
              type="submit"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#022F56] px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#064378]"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#59CA93]" />
              <span>Generate SHA-256 Stream Key</span>
            </button>
          </form>

          <div className="mt-5 rounded-xl border border-slate-200 bg-[#F4F7FA] p-3.5 text-xs text-slate-700">
            <div className="mb-1.5 flex items-center gap-1.5 font-extrabold text-[#022F56]">
              <ShieldCheck className="h-4 w-4 text-[#022F56]" />
              <span>OBS Studio Ingestion Guide</span>
            </div>
            <p className="font-medium">1. Open OBS → Settings → Stream → Service: Custom</p>
            <p className="mt-1 font-medium break-all">
              2. Server: <code className="rounded bg-white px-1.5 py-0.5 font-mono font-bold text-[#022F56]">{rtmpBase}</code>
            </p>
            <p className="mt-1 font-medium">3. Stream Key: Paste generated key &amp; click Start Streaming.</p>
          </div>
        </div>

        {/* Channel List + 1-Click Live Broadcast Controls */}
        <div className="space-y-4 lg:col-span-8">
          {streams.map((s) => {
            const isLive = s.status === "active";
            const rawKey = revealedKeys[s._id];
            return (
              <div
                key={s._id}
                className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          isLive
                            ? "bg-[#59CA93] text-[#022F56]"
                            : s.status === "banned"
                            ? "bg-red-100 text-red-800"
                            : "bg-slate-200 text-[#022F56]"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isLive ? "animate-pulse bg-[#022F56]" : "bg-slate-500"
                          }`}
                        />
                        {s.status}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-slate-500">
                        ID: {s._id}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-base font-extrabold text-[#022F56]">{s.title}</h3>
                    <p className="text-xs font-medium text-slate-600">{s.description || s.category}</p>
                  </div>

                  <button
                    onClick={() => handleRotateKey(s._id)}
                    disabled={busyId === s._id}
                    className="flex items-center gap-1.5 rounded-xl border border-[#022F56]/25 bg-[#F4F7FA] px-3 py-2 text-xs font-bold text-[#022F56] hover:bg-[#59CA93]/25 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Rotate RTMP Key</span>
                  </button>
                </div>

                {/* Stream Key Display */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#022F56] px-3.5 py-2.5 text-white">
                  <div className="font-mono text-xs break-all">
                    <span className="text-slate-300">Stream Key: </span>
                    <span className="font-bold text-[#59CA93]">
                      {rawKey || s.streamKeyPreview || "Hashed in MongoDB (rotate to reveal)"}
                    </span>
                  </div>
                  {rawKey && (
                    <button
                      onClick={() => copyText(s._id, rawKey)}
                      className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20"
                    >
                      {copiedId === s._id ? (
                        <>
                          <Check className="h-3 w-3 text-[#59CA93]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Live FFmpeg -> RTMP Controls */}
                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  {!isLive ? (
                    <>
                      <button
                        disabled={busyId === s._id}
                        onClick={() => handleSimulate(s._id, "start", "normal")}
                        className="flex items-center gap-1.5 rounded-xl bg-[#59CA93] px-3.5 py-2 text-xs font-extrabold text-[#022F56] shadow-sm hover:bg-[#46B881] disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>Start Live Broadcast (Normal)</span>
                      </button>

                      <button
                        disabled={busyId === s._id}
                        onClick={() => handleSimulate(s._id, "start", "violence")}
                        className="flex items-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-800 hover:bg-red-100 disabled:opacity-50"
                      >
                        <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                        <span>Simulate Violation Feed (AI Trigger)</span>
                      </button>

                      <button
                        disabled={busyId === s._id}
                        onClick={() => handleSimulate(s._id, "start", "degradation")}
                        className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                      >
                        <span>Simulate Signal Degradation</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        disabled={busyId === s._id}
                        onClick={() => handleSimulate(s._id, "stop")}
                        className="flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
                      >
                        <Square className="h-3.5 w-3.5" />
                        <span>End Broadcast</span>
                      </button>
                      <Link
                        href="/"
                        className="rounded-xl bg-[#022F56] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#064378]"
                      >
                        Watch Encrypted Stream →
                      </Link>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
