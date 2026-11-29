import { OxiBounceError } from "../error.ts";
import { emailCheckResultFromApi } from "../objects/email-check-result.ts";
import type { EmailCheckResult } from "../objects/email-check-result.ts";
import { EmailList, emailListFromApi } from "../objects/email-list.ts";
import type { Transport } from "../transport.ts";
import { expectListOfObjects, expectObject, expectSuccess, libraryError, requestJson, segment } from "./component.ts";

/**
 * Content of a list to upload: the text or bytes of a CSV or JSON file, a Blob / File,
 * or directly an array of objects having an "email" property (sent as JSON).
 */
export type ListContent = string | Uint8Array | ArrayBuffer | Blob | ReadonlyArray<Record<string, unknown>>;

/** Filters accepted by getListResults() (the legacy spelling "NOT_SURE" is also accepted). */
const FILTERS: readonly string[] = ["OK", "KO", "NOTSURE"];

/**
 * Upload lists of email addresses, run their analysis and get the results.
 *
 * @see https://api.oxibounce.com/doc/#/list
 */
export class ListAPI {
  readonly #transport: Transport;

  /** @internal Use `client.listAPI`. */
  constructor(transport: Transport) {
    this.#transport = transport;
  }

  /**
   * Gets all the lists of your account.
   *
   * Route: GET /list — https://api.oxibounce.com/doc/#/list/get_list
   *
   * @returns The lists (an empty array when the account has none).
   * @throws {OxiBounceError}
   */
  async getLists(): Promise<EmailList[]> {
    let answer: unknown;
    try {
      answer = await requestJson(this.#transport, "GET", "/list");
    } catch (e) {
      if (e instanceof OxiBounceError && e.httpStatus === 404) {
        // The API answers "404 List not found" when the account has no list
        return [];
      }
      throw e;
    }
    return expectListOfObjects(this.#transport, answer, "/list").map(emailListFromApi);
  }

  /**
   * Gets a list by its ID (use it to follow the progress of the import and of the analysis).
   *
   * Route: GET /list/{id} — https://api.oxibounce.com/doc/#/list/get_list__id_
   *
   * @param id The ID of the list.
   * @returns The list information, or null when the list does not exist (the API answers 404).
   * @throws {OxiBounceError}
   */
  async getList(id: string | number): Promise<EmailList | null> {
    try {
      return await this.#fetchList(id);
    } catch (e) {
      if (e instanceof OxiBounceError && e.httpStatus === 404) {
        return null;
      }
      throw e;
    }
  }

  /** GET /list/{id}, 404 included as an error. */
  async #fetchList(id: string | number): Promise<EmailList> {
    const route = "/list/" + segment(id);
    const answer = await requestJson(this.#transport, "GET", route);
    return emailListFromApi(expectObject(this.#transport, answer, route));
  }

  /**
   * Uploads a list of email addresses, as CSV or JSON.
   *
   * - CSV: one address per line, or several columns separated by ",", ";", tab or "|"
   *   (the column holding the addresses is detected automatically, a header row is optional).
   *   Maximum size: 20 MB.
   * - JSON: an array of objects having an "email" property; other properties are kept
   *   with the address. Example: `[{"name": "Alice", "email": "alice@example.com"}]`.
   *   An array of objects can also be given directly.
   *
   * The format is detected from the extension of `fileName` (.csv / .json), or from the content.
   * The list is created with the status IMPORTING, then becomes WAITING: call {@link startList}
   * to run the analysis (nothing is charged before).
   *
   * Route: POST /list — https://api.oxibounce.com/doc/#/list/post_list
   *
   * @param content The content of the file: text, bytes, Blob / File, or an array of objects.
   * @param fileName Name of the file (e.g. "customers.csv"): gives the format and the default name of the list.
   * @param name Name of the list (default: the file name).
   * @returns The list information.
   * @throws {OxiBounceError} 666 when the content is empty, is an Excel file or is not a valid JSON array,
   *   400 when the API rejects the file (format, size).
   */
  async addList(content: ListContent, fileName: string, name?: string): Promise<EmailList> {
    const baseName = (fileName ?? "").split(/[\\/]/).pop()?.trim() ?? "";
    if (baseName === "") {
      throw libraryError("A file name is required (e.g. \"customers.csv\")", OxiBounceError.REASON_INVALID_ARGUMENT);
    }

    const extension = baseName.includes(".") ? (baseName.split(".").pop() ?? "").toLowerCase() : "";
    if (extension === "xlsx" || extension === "xls") {
      throw libraryError(
        `Only CSV and JSON files can be uploaded (convert ${baseName} to CSV)`,
        OxiBounceError.REASON_INVALID_FILE,
      );
    }

    const isArray = Array.isArray(content);
    const bytes = await toBytes(content);
    if (bytes.length === 0) {
      throw libraryError("The list to upload is empty", OxiBounceError.REASON_INVALID_FILE);
    }

    const isJson = isJsonContent(bytes, isArray ? "json" : extension);
    let uploadName = name !== undefined && name.trim() !== "" ? name.trim() : baseName;
    let contentType: string;
    if (isJson) {
      contentType = "application/json";
    } else {
      // The API only accepts CSV files whose name ends with ".csv" (it removes this extension from the list name)
      contentType = "text/csv";
      if (!uploadName.toLowerCase().endsWith(".csv")) {
        uploadName += ".csv";
      }
    }

    const answer = await requestJson(this.#transport, "POST", "/list", {
      multipart: () => {
        const form = new FormData();
        form.append("file", new Blob([bytes], { type: contentType }), uploadName);
        return form;
      },
    });
    return emailListFromApi(expectObject(this.#transport, answer, "/list"));
  }

  /**
   * Deletes a list by its ID (a list being analysed must be stopped first).
   *
   * Route: DELETE /list/{id} — https://api.oxibounce.com/doc/#/list/delete_list__id_
   *
   * @param id The ID of the list.
   * @throws {OxiBounceError} 404 when the list does not exist, 400 "List in progress, please stop it first".
   */
  async deleteList(id: string | number): Promise<void> {
    expectSuccess(this.#transport, await requestJson(this.#transport, "DELETE", "/list/" + segment(id)));
  }

  /**
   * Gets the results of a list. The list must be DONE or CANCELED (for a CANCELED list,
   * the addresses that were not checked have the result `RESULT_CANCELED`).
   *
   * Lines without any result (duplicates) are not returned. Each result is an EmailCheckResult;
   * its `status` is DONE for a checked address, or EMPTY / INVALID for a line rejected during the import.
   *
   * Route: GET /list/{id}/results — https://api.oxibounce.com/doc/#/list/get_list__id__results
   *
   * @param id The ID of the list.
   * @param filterOn Keep only the results OK, KO or NOTSURE (use the `EmailCheckResult.RESULT_*` constants, any case).
   * @returns The results of the list.
   * @throws {OxiBounceError} 666 when the list is not DONE / CANCELED or the filter is invalid, 404…
   */
  async getListResults(id: string | number, filterOn?: string | null): Promise<EmailCheckResult[]> {
    let filter: string | null = null;
    if (filterOn !== undefined && filterOn !== null && filterOn.trim() !== "") {
      filter = filterOn.trim().toUpperCase();
      if (filter === "NOT_SURE") {
        // Wrong value of RESULT_NOTSURE in the PHP library up to 2.0.0
        filter = "NOTSURE";
      }
      if (!FILTERS.includes(filter)) {
        throw libraryError("Filter must be OK, KO or NOTSURE", OxiBounceError.REASON_INVALID_ARGUMENT);
      }
    }

    // Check that the list exists (404 otherwise) and is DONE or CANCELED
    const list = await this.#fetchList(id);
    if (list.status !== EmailList.STATUS_DONE && list.status !== EmailList.STATUS_CANCELED) {
      throw libraryError("The list must be DONE or CANCELED", OxiBounceError.REASON_INVALID_ARGUMENT);
    }

    const route = "/list/" + segment(id) + "/results";
    const answer = await requestJson(this.#transport, "GET", route, filter !== null ? { query: { filter } } : {});
    return expectListOfObjects(this.#transport, answer, route)
      .map(emailCheckResultFromApi)
      .filter((result) => result.result !== "");
  }

  /**
   * Starts the analysis of a list. The list must be WAITING; the credits are used at this step
   * (one per address, see `EmailList.totalCost`).
   *
   * Route: POST /list/{id}/start — https://api.oxibounce.com/doc/#/list/post_list__id__start
   *
   * @param id The ID of the list.
   * @param advanced Advanced analysis using greylisting (more reliable, slower). Default false.
   * @throws {OxiBounceError} 402 "Not enough credit", 400 when the list is not WAITING
   *   ("List already in progress", "List import in progress"…), 404.
   */
  async startList(id: string | number, advanced = false): Promise<void> {
    const route = "/list/" + segment(id) + "/start";
    expectSuccess(this.#transport, await requestJson(this.#transport, "POST", route, advanced ? { query: { adv: "1" } } : {}));
  }

  /**
   * Stops the analysis of a list (its status becomes CANCELED).
   *
   * Route: POST /list/{id}/stop — https://api.oxibounce.com/doc/#/list/post_list__id__stop
   *
   * @param id The ID of the list.
   * @throws {OxiBounceError} 400 "List not in progress", 404.
   */
  async stopList(id: string | number): Promise<void> {
    expectSuccess(this.#transport, await requestJson(this.#transport, "POST", "/list/" + segment(id) + "/stop"));
  }
}

/** Bytes of the content to upload (an array of objects is encoded as JSON). */
async function toBytes(content: ListContent): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof content === "string") {
    return new TextEncoder().encode(content);
  }
  if (content instanceof Uint8Array) {
    return new Uint8Array(content);
  }
  if (content instanceof ArrayBuffer) {
    return new Uint8Array(content.slice(0));
  }
  if (typeof Blob !== "undefined" && content instanceof Blob) {
    return new Uint8Array(await content.arrayBuffer());
  }
  if (Array.isArray(content)) {
    return new TextEncoder().encode(JSON.stringify(content));
  }
  throw libraryError(
    "The list must be a string, a Uint8Array, an ArrayBuffer, a Blob or an array of objects",
    OxiBounceError.REASON_INVALID_ARGUMENT,
  );
}

/**
 * True when the content is JSON: extension .json, or content starting with "[" or "{".
 * JSON must be a non-empty array.
 *
 * @throws {OxiBounceError} When JSON content is not a non-empty array (code 666).
 */
function isJsonContent(bytes: Uint8Array, extension: string): boolean {
  if (extension === "csv") {
    return false;
  }
  const text = new TextDecoder().decode(bytes).replace(/^﻿/, "");
  if (extension !== "json") {
    const start = text.slice(0, 64).trimStart();
    if (!start.startsWith("[") && !start.startsWith("{")) {
      return false;
    }
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = undefined;
  }
  if (!Array.isArray(data) || data.length === 0) {
    throw libraryError(
      "The JSON content must be a non-empty array of objects having an \"email\" property",
      OxiBounceError.REASON_INVALID_FILE,
    );
  }
  return true;
}
