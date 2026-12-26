import jsQR from "jsqr";
import { normalizeCheckinInput } from "./format.ts";

export interface ScannedPayloadOk {
  ok: true;
  payload: string;
  checkinCode: string;
  method: "qr";
}

export interface ScannedPayloadErr {
  ok: false;
  reason: string;
}

export type ScannedPayloadResult = ScannedPayloadOk | ScannedPayloadErr;

export function parseScannedCheckinPayload(
  rawText: string,
  expectedConferenceCode: string
): ScannedPayloadResult {
  const cleaned = String(rawText ?? "").trim();
  if (!cleaned) {
    return { ok: false, reason: "未识别到有效的会议签到二维码，请重新对准。" };
  }

  const expected = expectedConferenceCode.trim().toUpperCase();
  if (cleaned.toUpperCase().startsWith("CONFMIND:")) {
    const parts = cleaned.split(":").map((part) => part.trim());
    if (parts.length < 3 || !parts[1] || !parts[2]) {
      return { ok: false, reason: "二维码内容格式不完整，请重新对准电子参会证。" };
    }
    const confCode = parts[1].toUpperCase();
    if (expected && confCode !== expected) {
      return {
        ok: false,
        reason: `该二维码属于会议 ${confCode}，与当前会议 ${expected} 不符。`,
      };
    }
    const checkinCode = normalizeCheckinInput(parts[2]);
    if (!checkinCode || checkinCode.length < 4) {
      return { ok: false, reason: "二维码中的签到码无效，请重新对准。" };
    }
    const targetConf = expected || confCode;
    return {
      ok: true,
      payload: `CONFMIND:${targetConf}:${checkinCode}`,
      checkinCode,
      method: "qr",
    };
  }

  const checkinCode = normalizeCheckinInput(cleaned);
  if (!checkinCode || checkinCode.length < 4) {
    return { ok: false, reason: "未识别到有效的会议签到二维码，请重新对准。" };
  }
  return {
    ok: true,
    payload: checkinCode,
    checkinCode,
    method: "qr",
  };
}

export interface ScanCooldownGuard {
  shouldAccept: (code: string, now?: number) => boolean;
  reset: () => void;
}

export function createScanCooldownGuard(cooldownMs = 2500): ScanCooldownGuard {
  const lastSeen = new Map<string, number>();

  return {
    shouldAccept(code: string, now = Date.now()) {
      const normalized = normalizeCheckinInput(code);
      if (!normalized) return false;
      const prev = lastSeen.get(normalized);
      if (prev !== undefined && now - prev < cooldownMs) {
        return false;
      }
      lastSeen.set(normalized, now);
      return true;
    },
    reset() {
      lastSeen.clear();
    },
  };
}

export interface RawImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export function decodeImageDataQr(imageData: RawImageData): string | null {
  if (!imageData || imageData.width <= 0 || imageData.height <= 0) {
    return null;
  }
  const result = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: "attemptBoth",
  });
  return result?.data ? result.data.trim() : null;
}

export async function decodeQrImageFile(file: Blob): Promise<string | null> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("无法读取所选图片"));
      el.src = objectUrl;
    });

    const maxSide = 1200;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height);
    return decodeImageDataQr(data);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
