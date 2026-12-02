# SecureStream

**SecureStream: Secure Live Streaming with HTTP Live Streaming (HLS), Cryptographic Access Control, and Real-Time AI Analytics**

A full-stack Next.js (JSX) + Node-Media-Server + FFmpeg + Express + Python OpenCV + Gemini AI ecosystem demonstrating end-to-end encrypted live broadcasting, dynamic cryptographic access control, real-time computer vision content moderation, and agentic administrative governance.

## Architecture & Technologies

- **Frontend Portal**: Next.js 14 (App Router, JSX), Tailwind CSS, `hls.js` (HTML5 MSE + Web Worker AES-128 decryption)
- **RTMP Ingestion Gateway**: Node-Media-Server (`rtmp://localhost:1935/live`) with SHA-256 `prePublish` stream key authentication against MongoDB
- **Transcoding & Packaging**: FFmpeg (`ffmpeg-static`) generating 2s MPEG-TS chunks with real-time `AES-128-CBC` encryption and RFC 8216 `.m3u8` manifests
- **Key Distribution & Signed URLs**: Express.js microservice (`:4000`) enforcing HS256 Bearer JWT validation on `/api/v1/key/:streamId`, 60s-TTL HMAC Signed URLs on manifests, token-bucket rate limiting, and WebSocket telemetry
- **AI Stream Analytics**: Asynchronous Python 3.13 + OpenCV (`media-server/ai_worker.py`) sampling keyframes every 3 seconds + Gemini Vision escalation
- **Agentic Admin Assistant**: Gemini function-calling orchestrator (`get_active_streams`, `check_stream_health`, `terminate_stream`, `revoke_key`) for rapid MTTR governance
- **Database**: MongoDB + Mongoose (`securestream_db` with `ss_users`, `ss_streams`, `ss_keyvault`, `ss_moderationlogs`, `ss_audittrails`)

## Quick Start

1. Copy `.env.example` to `.env.local` and fill in your `MONGODB_URI`, secrets, and optional `GEMINI_API_KEY`.
2. Install Node dependencies and ensure Python 3 + `opencv-python` (`cv2`) + `numpy` are installed:
   ```bash
   npm install
   ```
3. Start the complete stack (Next.js `:3000`, Express Key/HLS/WS `:4000`, Node-Media-Server RTMP `:1935`):
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000` and sign in at `/login` using email & password (or the seeded demo role credentials).
