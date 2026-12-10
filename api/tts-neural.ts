import type { IncomingMessage, ServerResponse } from "http";
import { synthesizeNeuralSpeech, type VoiceGender } from "../lib/neuralTts.ts";

interface VercelLikeRequest extends IncomingMessage {
  body?: unknown;
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

async function parseJsonBody(req: VercelLikeRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === "object") {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export default async function handler(
  req: VercelLikeRequest,
  res: ServerResponse,
): Promise<void> {
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, 405, {
      code: "METHOD_NOT_ALLOWED",
      error: "Chỉ hỗ trợ phương thức POST.",
    });
    return;
  }

  try {
    const body = await parseJsonBody(req);
    const rawText = typeof body.text === "string" ? body.text : "";
    if (!rawText.trim()) {
      sendJson(res, 400, {
        code: "EMPTY_TEXT",
        error: "Nội dung văn bản cần đọc đang trống.",
      });
      return;
    }
    if (rawText.length > 3000) {
      sendJson(res, 400, {
        code: "TEXT_TOO_LONG",
        error: "Đoạn văn quá dài cho một lượt tổng hợp âm thanh.",
      });
      return;
    }

    const voice: VoiceGender = body.voice === "female" ? "female" : "male";
    const rawStyle = body.style;
    const style =
      rawStyle === "natural" || rawStyle === "calm" ? rawStyle : "warm";
    const isHeading = body.isHeading === true;
    const result = await synthesizeNeuralSpeech(rawText, voice, style, isHeading);

    res.statusCode = 200;
    res.setHeader("Content-Type", result.mimeType);
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.end(result.buffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === "EMPTY_TEXT") {
      sendJson(res, 400, {
        code: "EMPTY_TEXT",
        error: "Nội dung văn bản cần đọc đang trống.",
      });
      return;
    }
    if (message === "TEXT_TOO_LONG") {
      sendJson(res, 400, {
        code: "TEXT_TOO_LONG",
        error: "Đoạn văn quá dài cho một lượt tổng hợp âm thanh.",
      });
      return;
    }
    console.warn("[Vercel Neural TTS Error]", message.slice(0, 220));
    sendJson(res, 502, {
      code: "NEURAL_TTS_ERROR",
      error:
        "Kết nối máy chủ giọng đọc tạm gián đoạn. Vui lòng bấm Thử lại hoặc chuyển sang Giọng thiết bị (ngoại tuyến).",
    });
  }
}
