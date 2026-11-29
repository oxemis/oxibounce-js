import { MAX_CHECK_IDS } from "../configuration.ts";
import { OxiBounceError } from "../error.ts";
import { EmailCheck, emailCheckFromApi } from "../objects/email-check.ts";
import { emailCheckResultFromApi } from "../objects/email-check-result.ts";
import type { EmailCheckResult } from "../objects/email-check-result.ts";
import type { Transport } from "../transport.ts";
import { expectListOfObjects, requestJson } from "./component.ts";

/** Interval between two polls of `checkEmails()`, in milliseconds. */
const POLL_INTERVAL = 1000;

/** Results of checks, indexed by email address. */
export type EmailCheckResults = Record<string, EmailCheckResult>;

/**
 * Check email addresses one by one (synchronously or asynchronously).
 * To check many addresses, prefer the lists (`client.listAPI`).
 *
 * @see https://api.oxibounce.com/doc/#/check
 */
export class CheckAPI {
  readonly #transport: Transport;

  /** @internal Use `client.checkAPI`. */
  constructor(transport: Transport) {
    this.#transport = transport;
  }

  /**
   * Starts the check of one or several addresses, without waiting for the result.
   * Keep the returned objects (or their IDs) to get the results with {@link getCheckResultAsync}.
   *
   * One credit is used per address. The addresses are sent in the body of the request
   * (not in the URL).
   *
   * Route: POST /check — https://api.oxibounce.com/doc/#/check/post_check
   *
   * @param email The address to check; several addresses separated by ";", or an array.
   * @param advanced Advanced analysis using greylisting (more reliable, slower). Default false.
   * @returns One check per address (keep the ID to get the result).
   * @throws {OxiBounceError} 400 when no address is given or the credits are insufficient, 401, 0 on network error.
   */
  async runCheckAsync(email: string | readonly string[], advanced = false): Promise<EmailCheck[]> {
    const form: Record<string, string> = { email: splitList(email).join(";") };
    if (advanced) {
      form["adv"] = "1";
    }
    const answer = await requestJson(this.#transport, "POST", "/check", { form });
    return expectListOfObjects(this.#transport, answer, "/check").map(emailCheckFromApi);
  }

  /**
   * Gets the status and, when available, the result of checks started with {@link runCheckAsync}.
   * Batches of more than 100 checks are split automatically (the API accepts 100 IDs per call).
   *
   * @param emailChecks The checks you want the result of (EmailCheck objects or IDs).
   * @returns The status of the tests, indexed by email address (`{}` when none of them is found).
   * @throws {OxiBounceError} 0 on network error.
   */
  getCheckResultAsync(emailChecks: ReadonlyArray<EmailCheck | number | string>): Promise<EmailCheckResults> {
    const ids = emailChecks.map((check) => (check instanceof EmailCheck ? String(check.id) : String(check)));
    return this.getCheckResultAsyncFromId(ids.join(";"));
  }

  /**
   * Gets the status and, when available, the result of checks from their IDs.
   * Batches of more than 100 IDs are split automatically (the API accepts 100 IDs per call).
   *
   * The result is indexed by email address: if the same address was checked several times,
   * only one result is kept for it. IDs unknown to the API are ignored (`{}` when none is found:
   * the API answers 404 "Can't find the requested tests ids").
   *
   * Route: GET /check — https://api.oxibounce.com/doc/#/check/get_check
   *
   * @param id The ID of the test (several IDs separated by ";").
   * @returns The status of the tests, indexed by email address.
   * @throws {OxiBounceError} 400 when no ID is given, 0 on network error.
   */
  async getCheckResultAsyncFromId(id: string | number): Promise<EmailCheckResults> {
    let ids = [...new Set(splitList(String(id)))];
    if (ids.length === 0) {
      // Let the API answer its usual error ("Missing parameter : id")
      ids = [""];
    }

    const result: EmailCheckResults = {};
    for (let i = 0; i < ids.length; i += MAX_CHECK_IDS) {
      const chunk = ids.slice(i, i + MAX_CHECK_IDS);
      let answer: unknown;
      try {
        answer = await requestJson(this.#transport, "GET", "/check", { query: { id: chunk.join(";") } });
      } catch (e) {
        if (e instanceof OxiBounceError && e.httpStatus === 404) {
          // None of the IDs of this batch exists: nothing to add
          continue;
        }
        throw e;
      }
      for (const raw of expectListOfObjects(this.#transport, answer, "/check")) {
        const check = emailCheckResultFromApi(raw);
        // defineProperty: an address such as "__proto__" stays a plain key
        Object.defineProperty(result, check.email, { value: check, enumerable: true, writable: true, configurable: true });
      }
    }

    return result;
  }

  /**
   * Checks addresses and waits for the results, with a timeout. The results are polled every second.
   *
   * If the timeout is reached, some tests MAY still be "PENDING": some checks take time
   * because of the complexity of the tests (consider them as NOTSURE, or keep their ID
   * to get the result later).
   *
   * @param emails The addresses to check; several addresses separated by ";", or an array.
   * @param timeout Time allowed to check, in milliseconds (e.g. 10000 for 10 s). 0 (default) means no timeout.
   * @param advanced Advanced analysis using greylisting (more reliable, slower). Default false.
   * @returns The results, indexed by email address.
   * @throws {OxiBounceError}
   */
  async checkEmails(emails: string | readonly string[], timeout = 0, advanced = false): Promise<EmailCheckResults> {
    const tests = await this.runCheckAsync(emails, advanced);
    if (tests.length === 0) {
      return {};
    }

    const start = Date.now();
    let waited = 0;
    let results: EmailCheckResults = {};
    let read = false;
    let failures = 0;
    let lastError: OxiBounceError | null = null;
    let done: boolean;

    do {
      // We need at least 1 second to make the test!
      await this.#transport.sleep(POLL_INTERVAL);
      waited += POLL_INTERVAL;

      // A transient failure (network error, timeout, 429, 5xx) does not end the wait:
      // the addresses are already charged, the next poll will try again.
      done = false;
      try {
        results = await this.getCheckResultAsync(tests);
        read = true;
        failures = 0;
        done = !Object.values(results).some((r) => r.status === EmailCheck.STATUS_PENDING);
      } catch (e) {
        if (!(e instanceof OxiBounceError) || !isTransientFailure(e) || ++failures >= MAX_POLL_FAILURES) {
          throw e;
        }
        lastError = e;
      }

      if (!done && timeout > 0) {
        const elapsed = Math.max(Date.now() - start, waited);
        if (elapsed >= timeout) {
          if (!read && lastError !== null) {
            // Nothing could be read at all
            throw lastError;
          }
          // Timeout reached: we consider that the job is complete
          done = true;
        }
      }
    } while (!done);

    return results;
  }
}

/** Splits "a;b;c" (or an array) into a list of trimmed, non-empty values. */
function splitList(values: string | readonly unknown[]): string[] {
  const items: readonly unknown[] = typeof values === "string" ? [values] : values;
  const result: string[] = [];
  for (const item of items) {
    if (typeof item !== "string" && typeof item !== "number") {
      continue;
    }
    for (const value of String(item).split(";")) {
      const v = value.trim();
      if (v !== "") {
        result.push(v);
      }
    }
  }
  return result;
}

/** Consecutive transient failures tolerated while checkEmails() waits for the results. */
export const MAX_POLL_FAILURES = 5;

/** Network error, timeout, 429 or 5xx: worth polling again. */
function isTransientFailure(e: OxiBounceError): boolean {
  const status = e.httpStatus;
  return e.isNetworkError || status === 429 || (status !== null && status >= 500);
}
