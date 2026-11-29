/**
 * Official TypeScript / JavaScript client of the OxiBounce API (email address verification).
 *
 * Works with Node.js ≥ 18, Deno, Bun and the serverless runtimes (Supabase Edge Functions,
 * Vercel, Cloudflare Workers): only standard Web APIs are used, no dependency.
 *
 * ```ts
 * import { OxiBounceClient } from "@oxemis/oxibounce";
 *
 * const client = new OxiBounceClient("API_LOGIN", "API_PASSWORD");
 * const results = await client.checkAPI.checkEmails("john.doe@example.com", 10);
 * for (const [email, result] of Object.entries(results)) {
 *   console.log(email, result.result, result.reason);
 * }
 * ```
 *
 * @see https://api.oxibounce.com/doc/
 * @module
 */

export { OxiBounceClient } from "./client.ts";
export type { OxiBounceClientOptions } from "./client.ts";
export { OxiBounceError } from "./error.ts";
export type { OxiBounceErrorOptions } from "./error.ts";
export { UserAPI } from "./components/user-api.ts";
export { CheckAPI, MAX_POLL_FAILURES } from "./components/check-api.ts";
export type { EmailCheckResults } from "./components/check-api.ts";
export { ListAPI } from "./components/list-api.ts";
export type { ListContent } from "./components/list-api.ts";
export { User } from "./objects/user.ts";
export type { UserData } from "./objects/user.ts";
export { EmailCheck } from "./objects/email-check.ts";
export type { EmailCheckData } from "./objects/email-check.ts";
export { EmailCheckResult } from "./objects/email-check-result.ts";
export type { EmailCheckResultData } from "./objects/email-check-result.ts";
export { EmailList } from "./objects/email-list.ts";
export type { EmailListData } from "./objects/email-list.ts";
export type { LastResponse } from "./transport.ts";
export {
  CALENDAR_TIMEZONE,
  DEFAULT_BASE_URL,
  DEFAULT_MAX_RETRIES,
  DEFAULT_TIMEOUT,
  MAX_CHECK_IDS,
  VERSION,
} from "./configuration.ts";
