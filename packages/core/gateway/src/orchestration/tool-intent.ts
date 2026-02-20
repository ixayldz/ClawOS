import type { ToolCall } from "@clawos/sandbox";

const DESTRUCTIVE_TOOLS = new Set([
  "fs.delete",
  "fs.write",
  "browser.form_submit",
  "http.post",
  "webhook.send",
  "payment.charge"
]);
const DEFAULT_FILE_PATH = "/workspace/tmp/mock-file.txt";
const DEFAULT_WRITABLE_PATH = "/workspace/tmp/generated-note.txt";
const DEFAULT_CALENDAR_START = "2026-02-19T09:00:00.000Z";
const DEFAULT_CALENDAR_END = "2026-02-19T18:00:00.000Z";

export interface DerivedToolIntent {
  toolCall: ToolCall;
  destructive: boolean;
  targetDomain?: string;
}

function tryExtractDomain(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

function extractUrl(content: string): string | undefined {
  const match = content.match(/https?:\/\/[^\s)]+/i);
  if (!match || !match[0]) {
    return undefined;
  }

  const trimmed = match[0].replace(/[.,;!?]+$/, "");
  try {
    return new URL(trimmed).toString();
  } catch {
    return undefined;
  }
}

function extractPath(content: string): string | undefined {
  const unixPath = content.match(/\/[a-z0-9._\-/]+/i);
  if (unixPath && unixPath[0]) {
    return unixPath[0];
  }

  const windowsPath = content.match(/[a-z]:\\[^\s]+/i);
  if (windowsPath && windowsPath[0]) {
    return windowsPath[0];
  }

  return undefined;
}

function withDomain(toolCall: ToolCall, destructive: boolean, url: string): DerivedToolIntent {
  const targetDomain = tryExtractDomain(url);
  return {
    toolCall,
    destructive,
    ...(targetDomain ? { targetDomain } : {})
  };
}

export function deriveToolIntentFromContent(content: string): DerivedToolIntent {
  const normalized = content.toLowerCase();
  const explicitUrl = extractUrl(content);
  const explicitPath = extractPath(content);

  if (normalized.includes("delete") || normalized.includes("remove")) {
    const toolCall: ToolCall = {
      name: "fs.delete",
      input: {
        path: explicitPath ?? DEFAULT_FILE_PATH
      }
    };
    return {
      toolCall,
      destructive: true
    };
  }

  if (
    normalized.includes("write file") ||
    normalized.includes("save file") ||
    normalized.includes("create file")
  ) {
    const toolCall: ToolCall = {
      name: "fs.write",
      input: {
        path: explicitPath ?? DEFAULT_WRITABLE_PATH,
        content: content
      }
    };

    return {
      toolCall,
      destructive: true
    };
  }

  if (
    normalized.includes("read file") ||
    normalized.includes("open file") ||
    normalized.includes("show file")
  ) {
    const toolCall: ToolCall = {
      name: "fs.read",
      input: {
        path: explicitPath ?? DEFAULT_FILE_PATH
      }
    };

    return {
      toolCall,
      destructive: false
    };
  }

  if (normalized.includes("screenshot") && explicitUrl) {
    const url = explicitUrl;
    return withDomain(
      {
        name: "browser.screenshot",
        input: {
          url
        }
      },
      false,
      url
    );
  }

  if (
    explicitUrl &&
    (normalized.includes("navigate") || normalized.includes("visit") || normalized.includes("open url"))
  ) {
    const url = explicitUrl;
    return withDomain(
      {
        name: "browser.navigate",
        input: {
          url
        }
      },
      false,
      url
    );
  }

  if (explicitUrl && (normalized.includes("form") || normalized.includes("submit"))) {
    const url = explicitUrl;
    return withDomain(
      {
        name: "browser.form_submit",
        input: {
          url,
          formData: {
            source: "clawos"
          }
        }
      },
      true,
      url
    );
  }

  if (explicitUrl && normalized.includes("webhook")) {
    const url = explicitUrl;
    return withDomain(
      {
        name: "webhook.send",
        input: {
          url,
          payload: {
            source: "clawos",
            message: content
          }
        }
      },
      true,
      url
    );
  }

  if (normalized.includes("calendar") || normalized.includes("schedule") || normalized.includes("meeting")) {
    const toolCall: ToolCall = {
      name: "calendar.read",
      input: {
        start: DEFAULT_CALENDAR_START,
        end: DEFAULT_CALENDAR_END
      }
    };
    return {
      toolCall,
      destructive: false
    };
  }

  if (
    explicitUrl &&
    (normalized.includes("post ") || normalized.includes("send http") || normalized.includes("http post"))
  ) {
    const url = explicitUrl;
    return withDomain(
      {
        name: "http.post",
        input: {
          url,
          json: {
            source: "clawos",
            content
          }
        }
      },
      true,
      url
    );
  }

  if (explicitUrl && (normalized.includes("http") || normalized.includes("fetch") || normalized.includes("get "))) {
    const url = explicitUrl;
    return withDomain(
      {
        name: "http.get",
        input: {
          url
        }
      },
      false,
      url
    );
  }

  const toolCall: ToolCall = {
    name: "notes.echo",
    input: {
      text: content
    }
  };

  return {
    toolCall,
    destructive: DESTRUCTIVE_TOOLS.has(toolCall.name)
  };
}
