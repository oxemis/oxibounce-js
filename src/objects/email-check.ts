import { fields, read, toCode, toInt, toStr } from "../mapping.ts";

/** Properties of an {@link EmailCheck}. */
export interface EmailCheckData {
  id?: number;
  email?: string;
  status?: string;
}

/**
 * A check started on one email address (answer of POST /check).
 * Keep it (or its ID) to get the result later.
 *
 * @see https://api.oxibounce.com/doc/#/check/post_check
 */
export class EmailCheck {
  /** The check is still running. */
  static readonly STATUS_PENDING = "PENDING";
  /** The check is complete: the result is available. */
  static readonly STATUS_DONE = "DONE";
  /** List results only: the line of the file was empty (not checked, not charged). */
  static readonly STATUS_EMPTY = "EMPTY";
  /** List results only: the address is a duplicate of another line (not checked, not charged). */
  static readonly STATUS_DUPLICATE = "DUPLICATE";
  /** List results only: the address has an invalid format (not checked online, not charged). */
  static readonly STATUS_INVALID = "INVALID";

  /** ID of the check (needed to get the result with `checkAPI.getCheckResultAsyncFromId()`). */
  readonly id: number;
  /** The email address checked. */
  readonly email: string;
  /**
   * Status of the check: `STATUS_PENDING` or `STATUS_DONE`.
   * Lines of a list result can also be `STATUS_EMPTY`, `STATUS_DUPLICATE` or `STATUS_INVALID`.
   */
  readonly status: string;

  constructor(data: EmailCheckData = {}) {
    this.id = data.id ?? 0;
    this.email = data.email ?? "";
    const status = (data.status ?? "").trim().toUpperCase();
    this.status = status !== "" ? status : EmailCheck.STATUS_PENDING;
  }

  /** True when the check is complete (status DONE). */
  isDone(): boolean {
    return this.status === EmailCheck.STATUS_DONE;
  }

  /** True when the check is still running (status PENDING). */
  isPending(): boolean {
    return this.status === EmailCheck.STATUS_PENDING;
  }
}

/** @internal Builds an EmailCheck from the JSON answer of the API. */
export function emailCheckFromApi(raw: unknown): EmailCheck {
  const f = fields(raw);
  return new EmailCheck({
    id: toInt(read(f, "ID")),
    email: toStr(read(f, "Email")),
    status: toCode(read(f, "Status")),
  });
}
