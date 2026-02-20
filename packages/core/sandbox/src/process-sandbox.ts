import { spawn } from "node:child_process";

import type { ToolCall, ToolResult } from "./types.js";

export const WORKER_SCRIPT = `
const fs = require("node:fs/promises");
const path = require("node:path");

const payloadArg = process.argv[1];
const start = Date.now();
const MAX_HTTP_BODY_CHARS = 200000;
const MAX_TEXT_OUTPUT_CHARS = 500000;
const MAX_DELAY_MS = 60000;
const MAX_CALENDAR_EVENTS = 500;

const fail = (message) => {
  process.stdout.write(JSON.stringify({
    ok: false,
    error: message,
    durationMs: Date.now() - start
  }));
};

const elapsedMs = () => Date.now() - start;

const assertString = (value, fieldName) => {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(fieldName + " must be a non-empty string");
  }
  return value;
};

const hasHeader = (headers, headerName) => {
  const expected = headerName.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === expected);
};

const normalizeHeaders = (value, fieldName) => {
  if (value === undefined) {
    return {};
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(fieldName + " must be an object");
  }

  const headers = {};
  for (const [key, rawValue] of Object.entries(value)) {
    if (rawValue === undefined || rawValue === null) {
      continue;
    }
    headers[key] = String(rawValue);
  }

  return headers;
};

const normalizeHttpUrl = (value, fieldName) => {
  const raw = assertString(value, fieldName);
  const parsed = new URL(raw);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(fieldName + " must use http or https protocol");
  }
  return parsed.toString();
};

const clampText = (text, maxChars) => {
  if (text.length <= maxChars) {
    return {
      value: text,
      truncated: false
    };
  }

  return {
    value: text.slice(0, maxChars),
    truncated: true
  };
};

const safeStringify = (value) => {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
};

const normalizeBody = (value, headers, defaultContentType) => {
  if (value === undefined || value === null) {
    return "";
  }

  if (typeof value === "string") {
    if (!hasHeader(headers, "content-type") && defaultContentType) {
      headers["content-type"] = defaultContentType;
    }
    return value;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    if (!hasHeader(headers, "content-type") && defaultContentType) {
      headers["content-type"] = defaultContentType;
    }
    return String(value);
  }

  if (!hasHeader(headers, "content-type")) {
    headers["content-type"] = "application/json";
  }
  return safeStringify(value);
};

const formUrlEncode = (value) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("formData must be an object");
  }

  const params = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(value)) {
    if (rawValue === undefined || rawValue === null) {
      continue;
    }
    params.set(key, String(rawValue));
  }
  return params.toString();
};

const parseIsoDate = (value, fieldName) => {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  const raw = assertString(value, fieldName);
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) {
    throw new Error(fieldName + " must be a valid ISO date string");
  }

  return new Date(ms).toISOString();
};

const sanitizeCalendarEvents = (value) => {
  if (!Array.isArray(value)) {
    return [];
  }

  const sanitized = [];
  for (const event of value.slice(0, MAX_CALENDAR_EVENTS)) {
    if (typeof event !== "object" || event === null) {
      continue;
    }

    const id = typeof event.id === "string" && event.id.length > 0
      ? event.id
      : "evt_" + Math.random().toString(16).slice(2);
    const title = typeof event.title === "string" && event.title.length > 0
      ? event.title
      : "Untitled event";
    const start = typeof event.start === "string" && !Number.isNaN(Date.parse(event.start))
      ? new Date(event.start).toISOString()
      : undefined;
    const end = typeof event.end === "string" && !Number.isNaN(Date.parse(event.end))
      ? new Date(event.end).toISOString()
      : undefined;
    const location = typeof event.location === "string" && event.location.length > 0
      ? event.location
      : undefined;

    if (!start) {
      continue;
    }

    sanitized.push({
      id,
      title,
      start,
      ...(end ? { end } : {}),
      ...(location ? { location } : {})
    });
  }

  return sanitized;
};

const filterEventsByRange = (events, startIso, endIso) => {
  if (!startIso && !endIso) {
    return events;
  }

  const rangeStartMs = startIso ? Date.parse(startIso) : Number.NEGATIVE_INFINITY;
  const rangeEndMs = endIso ? Date.parse(endIso) : Number.POSITIVE_INFINITY;

  return events.filter((event) => {
    const eventStartMs = Date.parse(event.start);
    const eventEndMs = event.end ? Date.parse(event.end) : eventStartMs;
    return eventEndMs >= rangeStartMs && eventStartMs <= rangeEndMs;
  });
};

const ensureCpuBudget = (limits) => {
  const maxCpuMs = limits && typeof limits.maxCpuMs === "number" && Number.isFinite(limits.maxCpuMs)
    ? Math.max(0, Math.floor(limits.maxCpuMs))
    : undefined;

  if (typeof maxCpuMs === "number" && maxCpuMs > 0 && elapsedMs() > maxCpuMs) {
    throw new Error("Sandbox CPU budget exceeded");
  }
};

const readResponseBody = async (response) => {
  const rawText = await response.text();
  return clampText(rawText, MAX_HTTP_BODY_CHARS);
};

const runHttpRequest = async (request) => {
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    ...(request.body !== undefined ? { body: request.body } : {})
  });

  const body = await readResponseBody(response);
  return {
    url: response.url || request.url,
    status: response.status,
    ok: response.ok,
    headers: Object.fromEntries(response.headers.entries()),
    body: body.value,
    bodyTruncated: body.truncated
  };
};

const buildSnapshot = (url, html) => {
  const titleMatch = html.match(/<title[^>]*>([^<]*)<\\/title>/i);
  const title = titleMatch && titleMatch[1] ? titleMatch[1].trim() : undefined;
  return {
    url,
    title,
    capturedAt: new Date().toISOString(),
    htmlLength: html.length,
    preview: html.slice(0, 4000)
  };
};

async function executeTool(toolCall, limits) {
  const input = toolCall && typeof toolCall.input === "object" && toolCall.input !== null
    ? toolCall.input
    : {};

  switch (toolCall.name) {
    case "notes.echo": {
      const delayMs =
        typeof input.delayMs === "number" && Number.isFinite(input.delayMs)
          ? Math.max(0, Math.min(Math.floor(input.delayMs), MAX_DELAY_MS))
          : 0;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }

      ensureCpuBudget(limits);
      return {
        echo: String(input.text ?? "")
      };
    }
    case "http.get": {
      const url = normalizeHttpUrl(input.url, "url");
      const headers = normalizeHeaders(input.headers, "headers");
      const output = await runHttpRequest({
        method: "GET",
        url,
        headers
      });
      ensureCpuBudget(limits);
      return output;
    }
    case "http.post": {
      const url = normalizeHttpUrl(input.url, "url");
      const headers = normalizeHeaders(input.headers, "headers");
      let body = normalizeBody(input.body, headers, "text/plain");
      if (input.json !== undefined) {
        body = normalizeBody(input.json, headers, "application/json");
      } else if (input.formData !== undefined) {
        if (!hasHeader(headers, "content-type")) {
          headers["content-type"] = "application/x-www-form-urlencoded";
        }
        body = formUrlEncode(input.formData);
      }

      const output = await runHttpRequest({
        method: "POST",
        url,
        headers,
        body
      });
      ensureCpuBudget(limits);
      return output;
    }
    case "fs.read": {
      const filePath = assertString(input.path, "path");
      const encoding =
        typeof input.encoding === "string" && input.encoding.length > 0
          ? input.encoding.toLowerCase()
          : "utf8";

      if (encoding === "base64") {
        const buffer = await fs.readFile(filePath);
        ensureCpuBudget(limits);
        return {
          path: filePath,
          encoding: "base64",
          content: buffer.toString("base64"),
          sizeBytes: buffer.length
        };
      }

      if (encoding !== "utf8") {
        throw new Error("fs.read supports only utf8 and base64 encodings");
      }

      const text = await fs.readFile(filePath, "utf8");
      const clamped = clampText(text, MAX_TEXT_OUTPUT_CHARS);
      ensureCpuBudget(limits);
      return {
        path: filePath,
        encoding: "utf8",
        content: clamped.value,
        sizeBytes: Buffer.byteLength(text, "utf8"),
        truncated: clamped.truncated
      };
    }
    case "fs.write": {
      const filePath = assertString(input.path, "path");
      const append = input.append === true;
      const content = input.json !== undefined
        ? safeStringify(input.json)
        : normalizeBody(input.content, {}, "text/plain");

      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, content, {
        encoding: "utf8",
        flag: append ? "a" : "w"
      });
      ensureCpuBudget(limits);
      return {
        path: filePath,
        append,
        writtenBytes: Buffer.byteLength(content, "utf8")
      };
    }
    case "fs.delete": {
      const filePath = assertString(input.path, "path");
      await fs.rm(filePath, { recursive: true, force: true });
      ensureCpuBudget(limits);
      return {
        deleted: filePath
      };
    }
    case "browser.navigate": {
      const url = normalizeHttpUrl(input.url, "url");
      const headers = normalizeHeaders(input.headers, "headers");
      const response = await fetch(url, {
        method: "GET",
        headers
      });
      const html = clampText(await response.text(), MAX_HTTP_BODY_CHARS);
      const snapshot = buildSnapshot(response.url || url, html.value);
      ensureCpuBudget(limits);
      return {
        url: snapshot.url,
        status: response.status,
        title: snapshot.title,
        contentLength: snapshot.htmlLength,
        contentTruncated: html.truncated
      };
    }
    case "browser.screenshot": {
      const url = normalizeHttpUrl(input.url, "url");
      const response = await fetch(url, {
        method: "GET",
        headers: normalizeHeaders(input.headers, "headers")
      });
      const html = clampText(await response.text(), MAX_HTTP_BODY_CHARS);
      const snapshot = buildSnapshot(response.url || url, html.value);
      const serialized = JSON.stringify(snapshot, null, 2);
      const outputPath = typeof input.outputPath === "string" ? input.outputPath : undefined;

      if (outputPath && outputPath.length > 0) {
        await fs.mkdir(path.dirname(outputPath), { recursive: true });
        await fs.writeFile(outputPath, serialized, "utf8");
        ensureCpuBudget(limits);
        return {
          url: snapshot.url,
          status: response.status,
          format: "json-snapshot",
          outputPath,
          bytes: Buffer.byteLength(serialized, "utf8")
        };
      }

      ensureCpuBudget(limits);
      return {
        url: snapshot.url,
        status: response.status,
        format: "json-snapshot",
        screenshotBase64: Buffer.from(serialized, "utf8").toString("base64"),
        bytes: Buffer.byteLength(serialized, "utf8")
      };
    }
    case "browser.form_submit": {
      const url = normalizeHttpUrl(input.url, "url");
      const headers = normalizeHeaders(input.headers, "headers");
      const method =
        typeof input.method === "string" && input.method.trim().length > 0
          ? input.method.toUpperCase()
          : "POST";
      const formBody = formUrlEncode(input.formData ?? {});

      if (!hasHeader(headers, "content-type")) {
        headers["content-type"] = "application/x-www-form-urlencoded";
      }

      const output = await runHttpRequest({
        method: method === "GET" ? "GET" : method,
        url: method === "GET" && formBody.length > 0 ? url + (url.includes("?") ? "&" : "?") + formBody : url,
        headers,
        ...(method === "GET" ? {} : { body: formBody })
      });
      ensureCpuBudget(limits);
      return {
        submitted: output.ok,
        url: output.url,
        status: output.status,
        response: output.body,
        responseTruncated: output.bodyTruncated
      };
    }
    case "calendar.read": {
      const startIso = parseIsoDate(input.start, "start");
      const endIso = parseIsoDate(input.end, "end");

      let events = [];
      if (typeof input.sourceFile === "string" && input.sourceFile.length > 0) {
        const raw = await fs.readFile(input.sourceFile, "utf8");
        const parsed = JSON.parse(raw);
        events = sanitizeCalendarEvents(parsed);
      } else {
        events = sanitizeCalendarEvents(input.events);
      }

      const filteredEvents = filterEventsByRange(events, startIso, endIso);
      ensureCpuBudget(limits);
      return {
        start: startIso ?? null,
        end: endIso ?? null,
        count: filteredEvents.length,
        events: filteredEvents
      };
    }
    case "webhook.send": {
      const url = normalizeHttpUrl(input.url, "url");
      const headers = normalizeHeaders(input.headers, "headers");
      const payload = input.payload !== undefined ? input.payload : input.body;
      const body = payload === undefined ? "" : normalizeBody(payload, headers, "application/json");

      const output = await runHttpRequest({
        method: "POST",
        url,
        headers,
        body
      });
      ensureCpuBudget(limits);
      return {
        delivered: output.ok,
        url: output.url,
        status: output.status,
        response: output.body,
        responseTruncated: output.bodyTruncated
      };
    }
    default:
      throw new Error("Unknown tool: " + String(toolCall.name));
  }
}

try {
  const payload = JSON.parse(Buffer.from(payloadArg, "base64").toString("utf8"));
  const toolCall = payload.toolCall;
  const limits = payload.limits && typeof payload.limits === "object" && payload.limits !== null
    ? payload.limits
    : {};

  if (!toolCall || typeof toolCall.name !== "string") {
    throw new Error("Invalid tool call payload");
  }

  executeTool(toolCall, limits)
    .then((output) => {
      process.stdout.write(JSON.stringify({
        ok: true,
        output,
        durationMs: elapsedMs()
      }));
    })
    .catch((error) => {
      const message = error instanceof Error ? error.message : "Unknown worker error";
      fail(message);
      process.exitCode = 1;
    });
} catch (error) {
  const message = error instanceof Error ? error.message : "Unknown worker error";
  fail(message);
  process.exitCode = 1;
}
`;

function parseWorkerOutput(raw: string, stderr: string, fallbackDurationMs: number): ToolResult {
  if (!raw) {
    return {
      ok: false,
      error: stderr || "Sandbox process returned no output",
      durationMs: fallbackDurationMs
    };
  }

  try {
    return JSON.parse(raw) as ToolResult;
  } catch {
    return {
      ok: false,
      error: `Invalid sandbox output: ${raw}`,
      durationMs: fallbackDurationMs
    };
  }
}

export interface SubprocessLimits {
  timeoutMs: number;
  maxMemoryMb?: number;
  maxCpuMs?: number;
}

export function runToolInSubprocess(
  toolCall: ToolCall,
  limits: SubprocessLimits
): Promise<ToolResult> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timeoutMs = limits.timeoutMs;
    const payload = Buffer.from(
      JSON.stringify({
        toolCall,
        limits: {
          ...(limits.maxCpuMs ? { maxCpuMs: limits.maxCpuMs } : {})
        }
      }),
      "utf8"
    ).toString("base64");
    const execArgv =
      limits.maxMemoryMb && Number.isFinite(limits.maxMemoryMb) && limits.maxMemoryMb > 0
        ? [`--max-old-space-size=${Math.max(16, Math.floor(limits.maxMemoryMb))}`]
        : [];
    const child = spawn(process.execPath, [...execArgv, "-e", WORKER_SCRIPT, payload], {
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });

    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.on("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });

    child.on("close", () => {
      clearTimeout(timeout);

      if (timedOut) {
        resolve({
          ok: false,
          error: "Sandbox execution timed out",
          durationMs: Date.now() - start,
          timedOut: true
        });
        return;
      }

      resolve(parseWorkerOutput(stdout, stderr, Date.now() - start));
    });
  });
}
