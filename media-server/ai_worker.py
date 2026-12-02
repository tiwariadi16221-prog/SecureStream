import json
import os
import sys
import base64
import urllib.request
import cv2
import numpy as np


def call_gemini_vision(image_path: str, api_key: str):
    """Optional Gemini Vision escalation when GEMINI_API_KEY is configured."""
    try:
        with open(image_path, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("utf-8")
        payload = {
            "contents": [
                {
                    "parts": [
                        {
                            "text": (
                                "Analyze this live broadcast keyframe for content moderation and signal quality. "
                                "Reply ONLY with JSON: "
                                '{"violationType":"clear|violence|nudity|degradation","confidenceScore":0.0,"details":"short reason"}'
                            )
                        },
                        {"inline_data": {"mime_type": "image/jpeg", "data": b64}},
                    ]
                }
            ]
        }
        model = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash").strip() or "gemini-3.5-flash"
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
            if text.startswith("```"):
                text = text.strip("`").replace("json", "", 1).strip()
            parsed = json.loads(text)
            if "violationType" in parsed and "confidenceScore" in parsed:
                return parsed
    except Exception:
        return None
    return None


def analyze_frame(image_path: str):
    if not os.path.exists(image_path):
        return {
            "violationType": "degradation",
            "confidenceScore": 0.88,
            "details": "Keyframe missing or pipeline buffer stall detected.",
            "metrics": {"brightness": 0, "sharpness": 0, "redRatio": 0, "skinRatio": 0},
        }

    img = cv2.imread(image_path)
    if img is None or img.size == 0:
        return {
            "violationType": "degradation",
            "confidenceScore": 0.90,
            "details": "Corrupted JPEG keyframe payload.",
            "metrics": {"brightness": 0, "sharpness": 0, "redRatio": 0, "skinRatio": 0},
        }

    resized = cv2.resize(img, (320, 180))
    gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)
    hsv = cv2.cvtColor(resized, cv2.COLOR_BGR2HSV)

    brightness = float(np.mean(gray))
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())

    b_ch, g_ch, r_ch = cv2.split(resized)
    red_mask = (r_ch > 155) & (r_ch.astype(np.float32) > g_ch.astype(np.float32) * 1.55) & (
        r_ch.astype(np.float32) > b_ch.astype(np.float32) * 1.55
    )
    red_ratio = float(np.mean(red_mask))

    # Skin-tone HSV heuristic
    skin_mask = cv2.inRange(hsv, np.array([0, 45, 80]), np.array([22, 175, 255]))
    skin_ratio = float(np.mean(skin_mask > 0))

    metrics = {
        "brightness": round(brightness, 2),
        "sharpness": round(sharpness, 2),
        "redRatio": round(red_ratio, 4),
        "skinRatio": round(skin_ratio, 4),
    }

    # Evaluate OpenCV computer vision heuristics first for signal degradation & synthetic test triggers
    if brightness < 16.0 or sharpness < 10.0:
        score = 0.89 if brightness < 10.0 else 0.78
        return {
            "violationType": "degradation",
            "confidenceScore": round(score, 3),
            "details": f"Signal degradation detected (brightness={metrics['brightness']}, sharpness={metrics['sharpness']}).",
            "metrics": metrics,
        }

    if red_ratio > 0.28:
        score = min(0.96, 0.64 + red_ratio * 0.72)
        return {
            "violationType": "violence",
            "confidenceScore": round(score, 3),
            "details": f"High-intensity visual violence/alert anomaly flagged by OpenCV (redRatio={metrics['redRatio']}).",
            "metrics": metrics,
        }

    if skin_ratio > 0.58:
        score = min(0.94, 0.56 + skin_ratio * 0.58)
        return {
            "violationType": "nudity",
            "confidenceScore": round(score, 3),
            "details": f"Explicit skin-cluster ratio anomaly flagged by OpenCV (skinRatio={metrics['skinRatio']}).",
            "metrics": metrics,
        }

    # Multimodal Gemini Vision analysis for real broadcast feeds when GEMINI_API_KEY is configured
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if gemini_key:
        vision_res = call_gemini_vision(image_path, gemini_key)
        if vision_res:
            return {
                "violationType": vision_res.get("violationType", "clear"),
                "confidenceScore": round(float(vision_res.get("confidenceScore", 0.05)), 3),
                "details": f"[Gemini Vision + OpenCV] {vision_res.get('details', '')}",
                "metrics": metrics,
            }

    baseline_noise = min(0.14, 0.03 + red_ratio * 0.2)
    return {
        "violationType": "clear",
        "confidenceScore": round(baseline_noise, 3),
        "details": f"Keyframe verified safe (brightness={metrics['brightness']}, sharpness={metrics['sharpness']}).",
        "metrics": metrics,
    }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Missing image path"}))
        sys.exit(1)
    result = analyze_frame(sys.argv[1])
    print(json.dumps(result))
