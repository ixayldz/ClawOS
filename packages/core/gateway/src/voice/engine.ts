import type {
  VisionAnalyzeRequest,
  VisionAnalyzeResponse,
  VoiceSynthesizeRequest,
  VoiceSynthesizeResponse,
  VoiceTranscribeRequest,
  VoiceTranscribeResponse
} from "@clawos/shared-types";

function toPseudoDurationMs(size: number, floor = 50): number {
  return Math.max(floor, Math.min(4000, size * 2));
}

export class VoiceEngine {
  transcribe(input: VoiceTranscribeRequest): VoiceTranscribeResponse {
    const startedAt = Date.now();
    const textInput = input.text?.trim();
    const transcript = textInput && textInput.length > 0 ? textInput : this.decodePseudoAudio(input.audioBase64);
    const confidence = transcript.length > 0 ? 0.93 : 0.51;
    const durationMs = toPseudoDurationMs(transcript.length, 80);

    return {
      transcript,
      model: "whisper",
      confidence,
      durationMs: Math.max(durationMs, Date.now() - startedAt)
    };
  }

  synthesize(input: VoiceSynthesizeRequest): VoiceSynthesizeResponse {
    const startedAt = Date.now();
    const normalized = input.text.trim();
    const payload = JSON.stringify({
      voice: input.voice ?? "piper-default",
      format: input.format ?? "wav",
      text: normalized
    });

    return {
      audioBase64: Buffer.from(payload, "utf8").toString("base64"),
      mimeType: input.format === "pcm" ? "audio/L16" : "audio/wav",
      model: "piper",
      durationMs: Math.max(toPseudoDurationMs(normalized.length, 60), Date.now() - startedAt)
    };
  }

  private decodePseudoAudio(audioBase64: string | undefined): string {
    if (!audioBase64 || audioBase64.trim().length === 0) {
      return "";
    }

    try {
      const decoded = Buffer.from(audioBase64, "base64").toString("utf8").trim();
      if (!decoded) {
        return "";
      }
      return decoded.slice(0, 2000);
    } catch {
      return "";
    }
  }

  analyzeImage(input: VisionAnalyzeRequest): VisionAnalyzeResponse {
    const startedAt = Date.now();
    const bytes = Buffer.from(input.imageBase64, "base64");
    const normalizedPrompt = input.prompt?.trim().toLowerCase() ?? "";
    const mimeType = input.mimeType?.trim().toLowerCase() ?? "";

    const tags = new Set<string>();
    if (mimeType.includes("png")) {
      tags.add("png");
    } else if (mimeType.includes("jpeg") || mimeType.includes("jpg")) {
      tags.add("jpeg");
    } else if (mimeType.includes("webp")) {
      tags.add("webp");
    } else {
      tags.add("image");
    }

    if (bytes.length > 500 * 1024) {
      tags.add("high-resolution");
    } else if (bytes.length > 100 * 1024) {
      tags.add("medium-resolution");
    } else {
      tags.add("thumbnail");
    }

    if (normalizedPrompt.includes("invoice")) {
      tags.add("invoice");
      tags.add("document");
    }
    if (normalizedPrompt.includes("person") || normalizedPrompt.includes("face")) {
      tags.add("person");
    }
    if (normalizedPrompt.includes("screen") || normalizedPrompt.includes("ui")) {
      tags.add("ui");
    }

    const sizeKb = Math.max(1, Math.round(bytes.length / 1024));
    const orderedTags = [...tags];
    const caption = `Pseudo-vision analysis detected ${orderedTags.join(", ")} content (${sizeKb} KB image).`;

    return {
      caption,
      tags: orderedTags,
      model: "vision-lite",
      confidence: 0.74,
      durationMs: Math.max(40, Date.now() - startedAt)
    };
  }
}
