/**
 * The only error thrown by this library.
 *
 * @module
 */

/** Options of the {@link OxiBounceError} constructor. */
export interface OxiBounceErrorOptions {
  /** HTTP status, `0` (network error) or `666` (error detected by the library). Default `0`. */
  code?: number;
  /** HTTP status of the response, if any. */
  httpStatus?: number | null;
  /** Raw body of the response, if any. */
  responseBody?: string | null;
  /** The "Reason" sent by the API, or the reason of an error detected by the library (`REASON_*` constants). */
  reason?: string | null;
  /** Additional details (e.g. the "DebugDetails" field sent by the API). */
  details?: unknown;
  /** Original error (network errors). */
  cause?: unknown;
  /** True when no answer was received from the API (DNS, timeout, connection refused…). */
  isNetworkError?: boolean;
}

/**
 * The only error thrown by this library.
 *
 * - `code` is the HTTP status returned by the API (400, 401, 402, 404, 500…),
 *   `0` for a network error, or `666` ({@link OxiBounceError.CODE_LIBRARY}) for an error
 *   detected by the library itself (invalid file, invalid argument, invalid answer);
 * - `message` is the message sent by the API (e.g. "Not enough credit");
 * - `reason` is the "Reason" sent by the API when it gives one; for an error detected by the
 *   library (code 666), one of the `REASON_*` constants; null otherwise (HTTP and network errors);
 * - `isNetworkError` is true when the API could not be reached;
 * - `httpStatus` and `responseBody` give the raw HTTP response, when there is one;
 * - `cause` is the original error of a network error.
 *
 * ```ts
 * try {
 *   await client.listAPI.startList(123456);
 * } catch (e) {
 *   if (e instanceof OxiBounceError && e.code === 402) {
 *     console.log("Not enough credits");
 *   }
 * }
 * ```
 */
export class OxiBounceError extends Error {
  /** Code used for errors detected by the library (invalid file, invalid argument, invalid answer…). */
  static readonly CODE_LIBRARY = 666;

  /** Error detected by the library: the API answered something that is not the expected JSON. */
  static readonly REASON_INVALID_RESPONSE = "INVALID_RESPONSE";
  /** Error detected by the library: the content to upload is not a valid CSV or JSON list. */
  static readonly REASON_INVALID_FILE = "INVALID_FILE";
  /** Error detected by the library: an argument is invalid. */
  static readonly REASON_INVALID_ARGUMENT = "INVALID_ARGUMENT";

  /** HTTP status, `0` (network error) or `666` (error detected by the library). */
  readonly code: number;
  /** HTTP status of the response, or null when the API could not be reached or the error was detected by the library. */
  readonly httpStatus: number | null;
  /** Raw body of the HTTP response, or null. */
  readonly responseBody: string | null;
  /**
   * The "Reason" sent by the API when it gives one; for an error detected by the library (code 666),
   * one of the `REASON_*` constants; null otherwise (HTTP errors, 429 included, and network errors).
   */
  readonly reason: string | null;
  /** Additional details, when the API sends some (e.g. its "DebugDetails" field), or null. */
  readonly details: unknown;
  /** True if no answer was received from the API (DNS error, timeout, connection refused…); the original error is in `cause`. */
  readonly isNetworkError: boolean;

  /**
   * @param message Error message.
   * @param options Code, HTTP status, response body, reason, details and original error.
   */
  constructor(message: string, options: OxiBounceErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "OxiBounceError";
    this.code = options.code ?? 0;
    this.httpStatus = options.httpStatus ?? null;
    this.responseBody = options.responseBody ?? null;
    this.reason = options.reason ?? null;
    this.details = options.details ?? null;
    this.isNetworkError = options.isNetworkError ?? false;
  }
}
