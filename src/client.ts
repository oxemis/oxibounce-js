import { CheckAPI } from "./components/check-api.ts";
import { ListAPI } from "./components/list-api.ts";
import { UserAPI } from "./components/user-api.ts";
import { DEFAULT_BASE_URL, DEFAULT_MAX_RETRIES, DEFAULT_TIMEOUT, VERSION } from "./configuration.ts";
import { base64, Transport } from "./transport.ts";
import type { FetchLike, LastResponse } from "./transport.ts";

/** Options of the {@link OxiBounceClient} constructor. */
export interface OxiBounceClientOptions {
  /** URL of the API (default https://api.oxibounce.com). */
  baseUrl?: string | undefined;
  /** Total timeout of a request, in milliseconds (default 30000; 0 = no timeout). */
  timeout?: number | undefined;
  /** Retries when the API answers "429 Too Many Requests" (default 3, the Retry-After header is honoured). */
  maxRetries?: number | undefined;
  /** Text appended to the User-Agent header (e.g. "my-app/1.2"). */
  userAgent?: string | undefined;
  /**
   * A function compatible with `fetch`, used for every request (default: the global `fetch`).
   * Useful for tests, proxies or logging.
   */
  fetch?: ((input: string, init: RequestInit) => Promise<Response>) | undefined;
  /**
   * Function used to wait between retries and polls, receives milliseconds (default: setTimeout).
   * For tests.
   */
  sleep?: ((ms: number) => Promise<void>) | undefined;
}

const OPTION_NAMES: readonly string[] = ["baseUrl", "timeout", "maxRetries", "userAgent", "fetch", "sleep"];

/**
 * API client for OxiBounce.
 *
 * ```ts
 * import { OxiBounceClient } from "@oxemis/oxibounce";
 *
 * const client = new OxiBounceClient("API_LOGIN", "API_PASSWORD");
 * const user = await client.userAPI.getUser();
 * ```
 *
 * @see https://api.oxibounce.com/doc/
 */
export class OxiBounceClient {
  /** Your OxiBounce account (credits, validity of the credits). */
  readonly userAPI: UserAPI;
  /** Check email addresses one by one (synchronously or asynchronously). */
  readonly checkAPI: CheckAPI;
  /** Upload lists of email addresses, run their analysis and download the results. */
  readonly listAPI: ListAPI;

  readonly #auth: string;
  readonly #baseUrl: string;
  readonly #userAgent: string;
  readonly #transport: Transport;

  /**
   * @param apiLogin Your API login (created in your account, OxiBounce section).
   * @param apiPassword Your API password.
   * @param options Optional settings (base URL, timeout, retries, User-Agent suffix, fetch).
   * @throws {TypeError} When an unknown option is given.
   */
  constructor(apiLogin: string, apiPassword: string, options: OxiBounceClientOptions = {}) {
    const unknown = Object.keys(options).filter((key) => !OPTION_NAMES.includes(key));
    if (unknown.length > 0) {
      throw new TypeError("Unknown option(s): " + unknown.join(", "));
    }

    this.#auth = base64(`${apiLogin}:${apiPassword}`);
    this.#baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.#userAgent = `oxibounce-js/${VERSION} (${runtimeName()})`;
    const suffix = options.userAgent?.trim() ?? "";
    if (suffix !== "") {
      this.#userAgent += " " + suffix;
    }

    const customFetch = options.fetch;
    const fetchFn: FetchLike = customFetch !== undefined
      ? (input, init) => customFetch(input, init)
      : (input, init) => globalThis.fetch(input, init);

    this.#transport = new Transport({
      baseUrl: this.#baseUrl,
      authorization: "Basic " + this.#auth,
      userAgent: this.#userAgent,
      timeout: options.timeout ?? DEFAULT_TIMEOUT,
      maxRetries: Math.max(0, Math.trunc(options.maxRetries ?? DEFAULT_MAX_RETRIES)),
      fetch: fetchFn,
      sleep: options.sleep ?? defaultSleep,
    });

    this.userAPI = new UserAPI(this.#transport);
    this.checkAPI = new CheckAPI(this.#transport);
    this.listAPI = new ListAPI(this.#transport);
  }

  /** Base64 of "login:password" (the value sent after "Basic " in the Authorization header). */
  getAuth(): string {
    return this.#auth;
  }

  /** Base URL of the API (without trailing slash). */
  getBaseUrl(): string {
    return this.#baseUrl;
  }

  /** User-Agent header sent with every request. */
  getUserAgent(): string {
    return this.#userAgent;
  }

  /** Last HTTP response received from the API (status, headers, raw body), or null. Useful for debugging. */
  getLastResponse(): LastResponse | null {
    return this.#transport.getLastResponse();
  }
}

/** The runtime, for the User-Agent: navigator.userAgent ("Node.js/22", "Deno/2.9.8"…), else "JavaScript". */
function runtimeName(): string {
  const nav = (globalThis as { navigator?: { userAgent?: unknown } }).navigator;
  const agent = typeof nav?.userAgent === "string" ? nav.userAgent.trim() : "";
  return agent !== "" ? agent : "JavaScript";
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (ms > 0) {
      setTimeout(resolve, ms);
    } else {
      resolve();
    }
  });
}
