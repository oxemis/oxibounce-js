/**
 * Helpers shared by the components (UserAPI, CheckAPI, ListAPI).
 *
 * @internal Not part of the public API of the library.
 * @module
 */

import { OxiBounceError } from "../error.ts";
import { fields, isObject, read } from "../mapping.ts";
import type { LastResponse, Transport, TransportRequest } from "../transport.ts";

/** Sends a request and decodes its JSON answer (null for a 204 or an empty body). */
export async function requestJson(
  transport: Transport,
  method: string,
  route: string,
  request: TransportRequest = {},
): Promise<unknown> {
  return decode(await transport.send(method, route, request));
}

/**
 * Decodes a JSON answer. A 204 or an empty body gives null; valid but "empty" JSON
 * (`[]`, `0`, `false`) is returned as is.
 *
 * @throws {OxiBounceError} When the body is not valid JSON (code 666).
 */
export function decode(response: LastResponse): unknown {
  if (response.status === 204 || response.body.trim() === "") {
    return null;
  }
  try {
    return JSON.parse(response.body) as unknown;
  } catch {
    throw libraryError(
      "Invalid JSON answer from API : " + response.body.slice(0, 500),
      OxiBounceError.REASON_INVALID_RESPONSE,
      response,
    );
  }
}

/** Throws when the answer is not a JSON object. */
export function expectObject(transport: Transport, answer: unknown, route: string): Record<string, unknown> {
  if (!isObject(answer)) {
    throw libraryError(
      `Unexpected answer from API for ${route} (an object was expected)`,
      OxiBounceError.REASON_INVALID_RESPONSE,
      transport.getLastResponse(),
    );
  }
  return answer;
}

/** Keeps the objects of a JSON array answer (null / 204 gives an empty array, a single object is tolerated). */
export function expectListOfObjects(transport: Transport, answer: unknown, route: string): Record<string, unknown>[] {
  if (answer === null) {
    return [];
  }
  if (isObject(answer)) {
    return [answer];
  }
  if (!Array.isArray(answer)) {
    throw libraryError(
      `Unexpected answer from API for ${route} (an array was expected)`,
      OxiBounceError.REASON_INVALID_RESPONSE,
      transport.getLastResponse(),
    );
  }
  return answer.filter(isObject);
}

/**
 * Checks the answer of an "action" route (`{"Code": 200, "Message": "OK"}`, or 204).
 *
 * @throws {OxiBounceError} When the answer reports a failure despite an HTTP success.
 */
export function expectSuccess(transport: Transport, answer: unknown): void {
  const last = transport.getLastResponse();
  if (isObject(answer)) {
    const f = fields(answer);
    const n = Number(read(f, "Code") ?? 200);
    if (Number.isFinite(n) && n >= 200 && n < 300) {
      return;
    }
    const message = read(f, "Message");
    const reason = read(f, "Reason");
    throw new OxiBounceError(typeof message === "string" && message !== "" ? message : `API error ${n}`, {
      code: Number.isInteger(n) && n > 0 ? n : OxiBounceError.CODE_LIBRARY,
      httpStatus: last?.status ?? null,
      responseBody: last?.body ?? null,
      reason: typeof reason === "string" && reason !== "" ? reason : null,
    });
  }
  if (answer === false) {
    throw libraryError("The API reported a failure", OxiBounceError.REASON_INVALID_RESPONSE, last);
  }
}

/** An error detected by the library (code 666). */
export function libraryError(message: string, reason: string, response: LastResponse | null = null): OxiBounceError {
  return new OxiBounceError(message, {
    code: OxiBounceError.CODE_LIBRARY,
    httpStatus: response?.status ?? null,
    responseBody: response?.body ?? null,
    reason,
  });
}

/** Path segment of an ID (URL-encoded). */
export function segment(id: string | number): string {
  return encodeURIComponent(String(id).trim());
}
