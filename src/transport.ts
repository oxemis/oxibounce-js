/**
 * HTTP transport shared by all the components of a client.
 *
 * - standard `fetch` only (Node ≥ 18, Deno, Bun, edge runtimes), or the one given in the options;
 * - HTTP errors (4xx / 5xx) and network errors become an OxiBounceError;
 * - "429 Too Many Requests" is retried, honouring the Retry-After header.
 *
 * @internal Not part of the public API of the library.
 * @module
 */

import { OxiBounceError } from "./error.ts";
import { fields, isObject, read } from "./mapping.ts";

/** A function compatible with the standard `fetch`. */
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** Last HTTP response received from the API. */
export interface LastResponse {
  /** HTTP status. */
  readonly status: number;
  /** HTTP reason phrase ("" when the server sends none, e.g. over HTTP/2). */
  readonly statusText: string;
  /** Response headers. */
  readonly headers: Headers;
  /** Raw body. */
  readonly body: string;
}

/** A request sent by a component. */
export interface TransportRequest {
  /** HTTP query parameters. */
  query?: Record<string, string>;
  /** Form fields sent in the body (application/x-www-form-urlencoded). */
  form?: Record<string, string>;
  /** Multipart body; built again for each attempt (a retried upload sends the whole file again). */
  multipart?: () => FormData;
}

/** @internal Settings of the transport. */
export interface TransportSettings {
  baseUrl: string;
  authorization: string;
  userAgent: string;
  /** Total timeout of a request, in milliseconds (0 = none). */
  timeout: number;
  maxRetries: number;
  fetch: FetchLike;
  /** Waits for the given number of milliseconds. */
  sleep: (ms: number) => Promise<void>;
}

/** Longest wait between two retries, in milliseconds. */
const MAX_RETRY_DELAY = 60_000;

/** @internal */
export class Transport {
  private readonly settings: TransportSettings;
  private last: LastResponse | null = null;

  constructor(settings: TransportSettings) {
    this.settings = settings;
  }

  /**
   * Sends a request and returns the response (status < 400).
   *
   * @throws {OxiBounceError} On HTTP error (code = HTTP status) or network error (code = 0).
   */
  async send(method: string, route: string, request: TransportRequest = {}): Promise<LastResponse> {
    let attempt = 0;

    for (;;) {
      const response = await this.sendOnce(method, route, request);
      this.last = response;

      if (response.status === 429 && attempt < this.settings.maxRetries) {
        attempt++;
        await this.settings.sleep(retryDelay(response.headers.get("Retry-After"), attempt));
        continue;
      }

      if (response.status >= 400) {
        throw errorFromResponse(response);
      }

      return response;
    }
  }

  /** Waits for the given number of milliseconds (used by the polling of `checkAPI.checkEmails()`). */
  sleep(ms: number): Promise<void> {
    return this.settings.sleep(ms);
  }

  /** Last HTTP response received (status, headers, raw body), or null. */
  getLastResponse(): LastResponse | null {
    return this.last;
  }

  private async sendOnce(method: string, route: string, request: TransportRequest): Promise<LastResponse> {
    let url = this.settings.baseUrl + route;
    if (request.query !== undefined && Object.keys(request.query).length > 0) {
      url += "?" + new URLSearchParams(request.query).toString();
    }

    const headers = new Headers({
      "Authorization": this.settings.authorization,
      "User-Agent": this.settings.userAgent,
      "Accept": "application/json",
    });
    let body: string | FormData | undefined;
    if (request.multipart !== undefined) {
      // The Content-Type (with its boundary) is set by fetch
      body = request.multipart();
    } else if (request.form !== undefined) {
      headers.set("Content-Type", "application/x-www-form-urlencoded");
      body = new URLSearchParams(request.form).toString();
    }

    const controller = new AbortController();
    const timeout = this.settings.timeout;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (timeout > 0) {
      timer = setTimeout(() => controller.abort(), timeout);
    }

    try {
      const init: RequestInit = { method, headers, signal: controller.signal };
      if (body !== undefined) {
        init.body = body;
      }
      const response = await this.settings.fetch(url, init);
      // The timeout also covers the reading of the body
      const text = response.status === 204 ? "" : await response.text();
      return { status: response.status, statusText: response.statusText, headers: response.headers, body: text };
    } catch (e) {
      if (e instanceof OxiBounceError) {
        throw e;
      }
      const message = controller.signal.aborted
        ? `timeout after ${timeout} ms`
        : e instanceof Error
          ? e.message
          : String(e);
      throw new OxiBounceError("Unable to reach the OxiBounce API: " + message, {
        code: 0,
        cause: e,
        isNetworkError: true,
      });
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
}

/** Delay before the next attempt, in milliseconds: Retry-After (seconds or HTTP date), else 1, 2, 4… s */
function retryDelay(header: string | null, attempt: number): number {
  const value = (header ?? "").trim();
  if (value !== "") {
    if (/^\d+$/.test(value)) {
      return Math.min(Number(value) * 1000, MAX_RETRY_DELAY);
    }
    const date = Date.parse(value);
    if (!Number.isNaN(date)) {
      return Math.max(0, Math.min(Math.round((date - Date.now()) / 1000) * 1000, MAX_RETRY_DELAY));
    }
  }
  return Math.min(1000 * 2 ** (attempt - 1), MAX_RETRY_DELAY);
}

/**
 * Builds the error from an HTTP error response of the API.
 * The API answers errors with `{"Code": 400, "Message": "..."}`.
 */
function errorFromResponse(response: LastResponse): OxiBounceError {
  const status = response.status;
  let message = `HTTP ${status} ${response.statusText}`.trim();
  let code = status;
  let details: unknown = null;
  let reason: string | null = null;

  let json: unknown;
  try {
    json = JSON.parse(response.body);
  } catch {
    json = undefined;
  }
  if (isObject(json)) {
    const f = fields(json);
    const apiMessage = read(f, "Message");
    if (typeof apiMessage === "string" || typeof apiMessage === "number" || typeof apiMessage === "boolean") {
      message = String(apiMessage);
    }
    const apiCode = Number(read(f, "Code"));
    if (Number.isInteger(apiCode) && apiCode > 0) {
      code = apiCode;
    }
    details = read(f, "DebugDetails") ?? null;
    const apiReason = read(f, "Reason");
    if (typeof apiReason === "string" && apiReason.trim() !== "") {
      reason = apiReason.trim();
    }
  } else if (typeof json === "string" && json !== "") {
    message = json;
  }

  return new OxiBounceError(message, {
    code,
    httpStatus: status,
    responseBody: response.body,
    reason,
    details,
  });
}

/** Base64 of a string, UTF-8 encoded (btoa alone only accepts Latin-1). */
export function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}
