/**
 * Library-wide constants.
 *
 * @module
 */

/** Version of this library (sent in the User-Agent header). */
export const VERSION = "1.0.0";

/** Default base URL of the OxiBounce API. */
export const DEFAULT_BASE_URL = "https://api.oxibounce.com";

/** Maximum number of test IDs accepted by GET /check in one call (the library splits larger batches). */
export const MAX_CHECK_IDS = 100;

/** Default total timeout of a request, in milliseconds. */
export const DEFAULT_TIMEOUT = 30_000;

/** Default number of retries when the API answers "429 Too Many Requests". */
export const DEFAULT_MAX_RETRIES = 3;

/** Time zone of the API (dates without offset, calendar days such as the last day of validity of credits). */
export const CALENDAR_TIMEZONE = "Europe/Paris";
