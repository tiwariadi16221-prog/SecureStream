"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  Tv,
  Lock,
  Radio,
  KeyRound,
  Clock,
  Activity,
  ShieldCheck,
  RefreshCw,
  LogIn,
} from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import HlsPlayer from "@/components/HlsPlayer";

export default function ViewerPortalPage() {
  const { user, token } = useAuth();
  const [streams, setStreams] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [playback, setPlayback] = useState(null);
  const [ttlRemaining, setTtlRemaining] = useState(0);
  const [cryptoLogs, setCryptoLogs] = useState([]);
  const [telemetry, setTelemetry] = useState({ bufferSec: 0, decryptedCount: 0 });
  const [loadingStreams, setLoadingStreams] = useState(true);
  const [playbackError, setPlaybackError] = useState("");

  const fetchStreams = useCallback(async () => {
    try {
      const res = await fetch("/api/streams", { cache: "no-store" });
      const data = await res.json();
      const list = data.streams || [];
      setStreams(list);
      setSelectedId((prev) => {
        if (prev && list.some((s) => s._id === prev)) return prev;
        const firstActive = list.find((s) => s.status === "active");
        return firstActive ? firstActive._id : list[0]?._id || null;
      });
    } catch {
      // ignore
    } finally {
      setLoadingStreams(false);
    }
  }, []);

  useEffect(() => {
    fetchStreams();
    const timer = setInterval(fetchStreams, 5000);
    return () => clearInterval(timer);
  }, [fetchStreams]);

  const loadPlayback = useCallback(
    async (streamId) => {
      if (!streamId || !user) {
        setPlayback(null);
        return;
      }
      setPlaybackError("");
      try {
        const res = await fetch(`/api/streams/${streamId}/playback`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) {
          setPlayback(null);
          setPlaybackError(data.error || "Stream offline.");
          return;
        }
        setPlayback(data);
        setTtlRemaining(Math.max(0, data.exp - Math.floor(Date.now() / 1000)));
        setCryptoLogs((prev) => [
          {
            time: new Date().toLocaleTimeString(),
            type: "SIGNED_URL_ISSUED",
            detail: `Issued 60s HMAC Signed URL (exp=${data.exp})`,
          },
          ...prev.slice(0, 14),
        ]);
      } catch (err) {
        setPlaybackError(err.message);
      }
    },
    [user]
  );

  const selectedStream = streams.find((s) => s._id === selectedId) || null;

  useEffect(() => {
    if (selectedStream?.status === "active" && user) {
      loadPlayback(selectedStream._id);
    } else {
      setPlayback(null);
      setPlaybackError("");
    }
  }, [selectedStream?._id, selectedStream?.status, user, loadPlayback]);

  useEffect(() => {
    if (!playback?.exp) return;
    const t = setInterval(() => {
      const rem = Math.max(0, playback.exp - Math.floor(Date.now() / 1000));
      setTtlRemaining(rem);
    }, 1000);
    return () => clearInterval(t);
  }, [playback?.exp]);

  function handleCryptoEvent(evt) {
    setCryptoLogs((prev) => [
      {
        time: new Date().toLocaleTimeString(),
        type: evt.type,
        detail: evt.detail,
      },
      ...prev.slice(0, 14),
    ]);
  }

  return (
    <div className="space-y-6">
      {/* Top Hero Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-300 bg-white p-5 shadow-sm md:flex-row md:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-[#022F56] px-2.5 py-0.5 font-mono text-[11px] font-bold text-white">
              RFC 8216 ENCRYPTED HLS
            </span>
            <span className="rounded-md bg-[#59CA93] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#022F56]">
              JWT + HMAC SIGNED URLs
            </span>
          </div>
          <h1 className="mt-2.5 text-xl font-extrabold text-[#022F56] sm:text-2xl">
            SecureStream Viewer Portal
          </h1>
          <p className="mt-1 text-xs font-medium text-slate-600 sm:text-sm">
            Authorized viewers fetch short-lived Signed URLs (.m3u8) and retrieve 16-byte AES-128
            keys via Bearer JWT for in-memory Web Worker decryption.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/broadcaster"
            className="flex items-center gap-1.5 rounded-xl bg-[#022F56] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#064378]"
          >
            <Radio className="h-3.5 w-3.5 text-[#59CA93]" />
            <span>Open Broadcaster Studio</span>
          </Link>
          <Link
            href="/security"
            className="flex items-center gap-1.5 rounded-xl bg-[#59CA93] px-4 py-2.5 text-xs font-bold text-[#022F56] shadow-sm transition hover:bg-[#46B881]"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#022F56]" />
            <span>Run Penetration Suite</span>
          </Link>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Main Video Stage + Crypto Inspector */}
        <div className="space-y-5 lg:col-span-8">
          {!user ? (
            <div className="flex aspect-video flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#022F56]/25 bg-white p-6 text-center shadow-sm sm:p-8">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#022F56] text-[#59CA93]">
                <Lock className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-extrabold text-[#022F56]">
                JWT Authentication Required for Key Delivery
              </h2>
              <p className="mt-1.5 max-w-md text-xs font-medium text-slate-600 sm:text-sm">
                Per FR-3 &amp; Algorithm 3, decryption keys (
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[#022F56]">
                  /api/v1/key/:streamId
                </code>
                ) and Signed Manifest URLs are denied (HTTP 401/403) to unauthenticated clients.
              </p>
              <Link
                href="/login"
                className="mt-5 flex items-center gap-2 rounded-xl bg-[#022F56] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#064378]"
              >
                <LogIn className="h-4 w-4 text-[#59CA93]" />
                <span>Sign In with Email &amp; Password</span>
              </Link>
            </div>
          ) : selectedStream?.status === "active" && playback ? (
            <HlsPlayer
              manifestUrl={playback.signedManifestUrl}
              jwtToken={playback.viewerJwt || token}
              onTelemetry={setTelemetry}
              onCryptoEvent={handleCryptoEvent}
            />
          ) : (
            <div className="flex aspect-video flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#022F56]/25 bg-white p-6 text-center shadow-sm sm:p-8">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F4F7FA] text-[#022F56]">
                <Tv className="h-6 w-6" />
              </div>
              <h2 className="text-base font-extrabold text-[#022F56] sm:text-lg">
                {selectedStream
                  ? `${selectedStream.title} is currently ${selectedStream.status.toUpperCase()}`
                  : "No Broadcast Selected"}
              </h2>
              <p className="mt-1.5 max-w-md text-xs font-medium text-slate-600 sm:text-sm">
                {playbackError ||
                  "Go to Broadcaster Studio to start a 1-click Live FFmpeg AES-128 Broadcast or push from OBS Studio over RTMP."}
              </p>
              <Link
                href="/broadcaster"
                className="mt-5 flex items-center gap-2 rounded-xl bg-[#59CA93] px-5 py-2.5 text-xs font-bold text-[#022F56] shadow-sm hover:bg-[#46B881]"
              >
                <Radio className="h-4 w-4 text-[#022F56]" />
                <span>Launch Live Broadcast</span>
              </Link>
            </div>
          )}

          {/* Cryptographic Handshake Inspector */}
          <div className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#022F56]" />
                <h3 className="text-sm font-extrabold text-[#022F56]">
                  Cryptographic Key Exchange &amp; Playback Handshake
                </h3>
              </div>
              {playback && (
                <button
                  onClick={() => loadPlayback(selectedStream._id)}
                  className="flex items-center gap-1.5 rounded-lg border border-[#022F56]/25 bg-[#F4F7FA] px-3 py-1.5 text-xs font-bold text-[#022F56] hover:bg-[#59CA93]/25"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Renew Signed URL</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-[#F4F7FA] p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                  <Clock className="h-3.5 w-3.5 text-[#022F56]" />
                  <span>Signed URL TTL</span>
                </div>
                <div className="mt-1 font-mono text-lg font-extrabold text-[#022F56]">
                  {playback ? `${ttlRemaining}s` : "--"}
                </div>
                <div className="text-[11px] font-medium text-slate-600">Max 60s anti-replay</div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-[#F4F7FA] p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                  <Lock className="h-3.5 w-3.5 text-[#022F56]" />
                  <span>AES Key ID</span>
                </div>
                <div className="mt-1 truncate font-mono text-sm font-extrabold text-[#022F56]">
                  {playback?.keyMeta?.keyId || "--"}
                </div>
                <div className="text-[11px] font-medium text-slate-600">
                  Rotation #{playback?.keyMeta?.rotationIndex || "-"}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-[#F4F7FA] p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                  <Activity className="h-3.5 w-3.5 text-[#022F56]" />
                  <span>Buffer Occupancy</span>
                </div>
                <div className="mt-1 font-mono text-lg font-extrabold text-[#022F56]">
                  {telemetry.bufferSec.toFixed(1)}s
                </div>
                <div className="text-[11px] font-medium text-slate-600">Safety threshold: 3.0s</div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-[#F4F7FA] p-3.5">
                <div className="text-[11px] font-bold text-slate-600">128-bit IV (CBC)</div>
                <div className="mt-1 truncate font-mono text-xs font-bold text-[#022F56]">
                  {playback?.keyMeta?.ivHex ? `0x${playback.keyMeta.ivHex}` : "--"}
                </div>
                <div className="text-[11px] font-medium text-slate-600">Web Worker RAM only</div>
              </div>
            </div>

            {/* Live Handshake Log */}
            <div className="mt-4 rounded-xl bg-[#022F56] p-3.5 text-white">
              <div className="mb-2 font-mono text-[11px] font-bold uppercase tracking-wider text-[#59CA93]">
                Real-Time Decryption &amp; Handshake Trace
              </div>
              <div className="max-h-40 space-y-1.5 overflow-y-auto font-mono text-[11px]">
                {cryptoLogs.length === 0 ? (
                  <p className="text-slate-300">
                    Start watching an active encrypted stream to observe live key fetches and .ts
                    chunk decryption.
                  </p>
                ) : (
                  cryptoLogs.map((log, i) => (
                    <div key={i} className="flex flex-wrap items-start gap-2">
                      <span className="text-slate-400">[{log.time}]</span>
                      <span
                        className={
                          log.type === "ACCESS_DENIED"
                            ? "font-bold text-red-300"
                            : log.type === "KEY_LOADED"
                            ? "font-bold text-[#59CA93]"
                            : "font-bold text-sky-300"
                        }
                      >
                        {log.type}
                      </span>
                      <span className="text-slate-100">{log.detail}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right Sidebar: Broadcast Channels */}
        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-[#022F56]">Broadcast Channels</h2>
              <button
                onClick={fetchStreams}
                className="rounded-lg border border-slate-300 bg-[#F4F7FA] p-1.5 text-[#022F56] hover:bg-[#59CA93]/25"
                title="Refresh channels"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>

            {loadingStreams ? (
              <p className="text-xs font-medium text-slate-600">Loading channels from MongoDB...</p>
            ) : (
              <div className="space-y-3">
                {streams.map((s) => {
                  const isSelected = s._id === selectedId;
                  const isLive = s.status === "active";
                  return (
                    <button
                      key={s._id}
                      onClick={() => setSelectedId(s._id)}
                      className={`w-full rounded-xl border-2 p-3.5 text-left transition ${
                        isSelected
                          ? "border-[#022F56] bg-[#59CA93]/15 shadow-sm"
                          : "border-slate-200 bg-[#F4F7FA] hover:border-[#022F56]/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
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
                              isLive
                                ? "animate-pulse bg-[#022F56]"
                                : s.status === "banned"
                                ? "bg-red-600"
                                : "bg-slate-500"
                            }`}
                          />
                          {s.status}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-slate-700">
                          {isLive ? `${s.ingressBitrate} kbps · ${s.fps} fps` : s.category}
                        </span>
                      </div>
                      <div className="mt-2 text-sm font-extrabold text-[#022F56]">{s.title}</div>
                      <div className="mt-1 text-xs font-medium text-slate-600">
                        Broadcaster: {s.creatorName}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
