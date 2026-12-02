"use client";

import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { Lock, AlertTriangle, RefreshCw } from "lucide-react";

export default function HlsPlayer({
  manifestUrl,
  jwtToken,
  muted = false,
  compact = false,
  onTelemetry,
  onCryptoEvent,
}) {
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const [status, setStatus] = useState("initializing");
  const [errorMsg, setErrorMsg] = useState("");
  const [bufferSec, setBufferSec] = useState(0);
  const [decryptedCount, setDecryptedCount] = useState(0);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !manifestUrl || !jwtToken) return;

    setStatus("connecting");
    setErrorMsg("");

    let retryTimer = null;
    let bufferTimer = null;

    if (!Hls.isSupported()) {
      setStatus("error");
      setErrorMsg("HTML5 Media Source Extensions (MSE) not supported in this browser.");
      return;
    }

    const hls = new Hls({
      enableWorker: true,
      lowLatencyMode: true,
      liveSyncDurationCount: 2,
      liveMaxLatencyDurationCount: 4,
      manifestLoadingMaxRetry: 10,
      manifestLoadingRetryDelay: 1200,
      xhrSetup: (xhr, url) => {
        if (url.includes("/api/v1/key/")) {
          xhr.setRequestHeader("Authorization", `Bearer ${jwtToken}`);
        }
      },
    });

    hlsRef.current = hls;

    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      setStatus("playing");
      onCryptoEvent?.({
        type: "MANIFEST_PARSED",
        detail: "Signed .m3u8 manifest verified and loaded.",
      });
      video.play().catch(() => {});
    });

    hls.on(Hls.Events.KEY_LOADED, (_evt, data) => {
      onCryptoEvent?.({
        type: "KEY_LOADED",
        detail: `Fetched 16-byte AES-128 key via Bearer JWT (${data?.frag?.decryptdata?.uri?.split("?")[0] || "/api/v1/key"})`,
      });
    });

    hls.on(Hls.Events.FRAG_DECRYPTED, (_evt, data) => {
      setDecryptedCount((prev) => prev + 1);
      onCryptoEvent?.({
        type: "FRAG_DECRYPTED",
        detail: `Decrypted AES-128-CBC segment #${data?.frag?.sn} in Web Worker RAM`,
      });
    });

    hls.on(Hls.Events.ERROR, (_evt, data) => {
      if (data.response?.code === 404 && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
        setStatus("buffering");
        setErrorMsg("Waiting for first encrypted MPEG-TS segments...");
        retryTimer = setTimeout(() => {
          setRetryTick((t) => t + 1);
        }, 1800);
        return;
      }

      if (data.response?.code === 401 || data.response?.code === 403 || data.response?.code === 410) {
        setStatus("blocked");
        setErrorMsg(
          `Access Denied (HTTP ${data.response.code}): Key or Signed URL rejected/revoked.`
        );
        onCryptoEvent?.({
          type: "ACCESS_DENIED",
          detail: `HTTP ${data.response.code} received during playback handshake.`,
        });
        return;
      }

      if (data.fatal) {
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls.startLoad();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else {
          setStatus("error");
          setErrorMsg(data.details || "Fatal HLS playback error");
        }
      }
    });

    hls.loadSource(manifestUrl);
    hls.attachMedia(video);

    bufferTimer = setInterval(() => {
      if (!video || !video.buffered) return;
      let bufLen = 0;
      const cur = video.currentTime;
      for (let i = 0; i < video.buffered.length; i++) {
        if (video.buffered.start(i) <= cur && cur <= video.buffered.end(i)) {
          bufLen = video.buffered.end(i) - cur;
          break;
        }
      }
      const rounded = Number(bufLen.toFixed(2));
      setBufferSec(rounded);
      onTelemetry?.({ bufferSec: rounded, decryptedCount });
    }, 800);

    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      if (bufferTimer) clearInterval(bufferTimer);
      hls.destroy();
      hlsRef.current = null;
    };
  }, [manifestUrl, jwtToken, retryTick]);

  return (
    <div className="relative overflow-hidden rounded-xl border-2 border-[#022F56]/25 bg-[#022F56] shadow-md">
      <video
        ref={videoRef}
        controls={!compact}
        muted={muted}
        autoPlay
        playsInline
        className={`w-full bg-black object-contain ${compact ? "aspect-video" : "aspect-video max-h-[540px]"}`}
      />

      {/* High-Contrast Brand Overlay Badges */}
      <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-wrap items-center gap-1.5 sm:left-3 sm:top-3">
        <span className="flex items-center gap-1 rounded-md bg-[#59CA93] px-2 py-0.5 font-mono text-[10px] font-bold text-[#022F56] shadow">
          <Lock className="h-3 w-3" />
          AES-128-CBC
        </span>
        <span className="rounded-md border border-white/25 bg-[#022F56]/90 px-2 py-0.5 font-mono text-[10px] font-semibold text-white shadow">
          BUF {bufferSec.toFixed(1)}s
        </span>
        {!compact && (
          <span className="rounded-md border border-white/25 bg-[#022F56]/90 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#59CA93] shadow">
            DECRYPTED: {decryptedCount} .ts
          </span>
        )}
      </div>

      {/* Buffering / Error State Overlay */}
      {(status === "buffering" || status === "blocked" || status === "error") && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/95 p-4 text-center backdrop-blur-sm">
          {status === "buffering" ? (
            <>
              <RefreshCw className="mb-2 h-7 w-7 animate-spin text-[#022F56]" />
              <p className="text-sm font-bold text-[#022F56]">{errorMsg}</p>
              <p className="mt-1 text-xs font-medium text-slate-600">
                FFmpeg is segmenting &amp; encrypting MPEG-TS chunks...
              </p>
            </>
          ) : (
            <>
              <AlertTriangle className="mb-2 h-7 w-7 text-red-600" />
              <p className="text-sm font-bold text-red-700">{errorMsg}</p>
              <button
                onClick={() => setRetryTick((t) => t + 1)}
                className="mt-3 rounded-lg bg-[#022F56] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#064378]"
              >
                Retry Handshake
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
