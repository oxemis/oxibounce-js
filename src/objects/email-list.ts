import { fields, read, toCode, toDate, toInt, toNullableInt, toStr } from "../mapping.ts";

/** Properties of an {@link EmailList}. */
export interface EmailListData {
  id?: number;
  name?: string;
  status?: string;
  createdAt?: Date;
  startedAt?: Date | null;
  endedAt?: Date | null;
  nbEmails?: number | null;
  nbEmailsInvalidFormat?: number | null;
  nbEmailsEmpty?: number | null;
  nbEmailsDuplicate?: number | null;
  totalCost?: number | null;
}

/**
 * A list of email addresses uploaded to OxiBounce (GET /list, GET /list/{id}, POST /list).
 *
 * Life cycle: IMPORTING (file being read) → WAITING (ready, call `listAPI.startList()`)
 * → PENDING (analysis running) → DONE. A stopped list becomes CANCELED;
 * a file in which no address was found becomes ERROR.
 *
 * @see https://api.oxibounce.com/doc/#/list
 */
export class EmailList {
  /** The analysis is running. */
  static readonly STATUS_PENDING = "PENDING";
  /** The analysis is complete: get the results with `listAPI.getListResults()`. */
  static readonly STATUS_DONE = "DONE";
  /** The list is imported and waits for `listAPI.startList()`. */
  static readonly STATUS_WAITING = "WAITING";
  /** The analysis was stopped with `listAPI.stopList()` (results available for the addresses already checked). */
  static readonly STATUS_CANCELED = "CANCELED";
  /** The file is being imported: wait until the status becomes WAITING. */
  static readonly STATUS_IMPORTING = "IMPORTING";
  /** The import failed (e.g. no email address found in the file). */
  static readonly STATUS_ERROR = "ERROR";

  /** ID of the list. */
  readonly id: number;
  /** Name of the list (based on the file name, without its ".csv" extension). */
  readonly name: string;
  /** Status of the list (see the `STATUS_*` constants). */
  readonly status: string;
  /** Creation date of the list. The API always sends it; should it be missing, 1970-01-01 is used. */
  readonly createdAt: Date;
  /** Date when the analysis was started (null if not started yet). */
  readonly startedAt: Date | null;
  /** Date when the analysis ended (null if not ended yet). */
  readonly endedAt: Date | null;
  /** Number of emails in the list (null while the list is IMPORTING). */
  readonly nbEmails: number | null;
  /** Number of invalid emails (based on the email format) in the list (null while the list is IMPORTING). */
  readonly nbEmailsInvalidFormat: number | null;
  /** Number of empty lines in the list (null while the list is IMPORTING). */
  readonly nbEmailsEmpty: number | null;
  /** Number of duplicate emails in the list (null while the list is IMPORTING). */
  readonly nbEmailsDuplicate: number | null;
  /**
   * Total cost of the list, in credits: the addresses that will really be checked (empty lines,
   * duplicates and invalid formats are not charged). Null while the list is IMPORTING.
   */
  readonly totalCost: number | null;

  constructor(data: EmailListData = {}) {
    this.id = data.id ?? 0;
    this.name = data.name ?? "";
    this.status = (data.status ?? "").trim().toUpperCase();
    this.createdAt = data.createdAt ?? new Date(0);
    this.startedAt = data.startedAt ?? null;
    this.endedAt = data.endedAt ?? null;
    this.nbEmails = data.nbEmails ?? null;
    this.nbEmailsInvalidFormat = data.nbEmailsInvalidFormat ?? null;
    this.nbEmailsEmpty = data.nbEmailsEmpty ?? null;
    this.nbEmailsDuplicate = data.nbEmailsDuplicate ?? null;
    this.totalCost = data.totalCost ?? null;
  }
}

/** @internal Builds an EmailList from the JSON answer of the API. */
export function emailListFromApi(raw: unknown): EmailList {
  const f = fields(raw);
  return new EmailList({
    id: toInt(read(f, "ID")),
    name: toStr(read(f, "Name")),
    status: toCode(read(f, "Status")),
    createdAt: toDate(read(f, "CreatedAt")) ?? new Date(0),
    startedAt: toDate(read(f, "StartedAt")),
    endedAt: toDate(read(f, "EndedAt")),
    nbEmails: toNullableInt(read(f, "NbEmails")),
    nbEmailsInvalidFormat: toNullableInt(read(f, "NbEmails_InvalidFormat", "NbEmailsInvalidFormat", "NbEmailsInvalid")),
    nbEmailsEmpty: toNullableInt(read(f, "NbEmails_Empty", "NbEmailsEmpty")),
    nbEmailsDuplicate: toNullableInt(read(f, "NbEmails_Duplicate", "NbEmailsDuplicate")),
    totalCost: toNullableInt(read(f, "TotalCost")),
  });
}
