import { fields, isObject, read, toBool, toCode, toInt, toStr } from "../mapping.ts";
import type { Fields } from "../mapping.ts";
import { EmailCheck } from "./email-check.ts";
import type { EmailCheckData } from "./email-check.ts";

/** Properties of an {@link EmailCheckResult}. */
export interface EmailCheckResultData extends EmailCheckData {
  result?: string;
  domain?: string;
  isDisposable?: boolean;
  isFormatValid?: boolean;
  isFreemail?: boolean;
  isRisky?: boolean;
  isRobot?: boolean;
  isRole?: boolean;
  mailSystem?: string;
  reason?: string;
  suggestion?: string;
}

/**
 * Result of the check of one email address (GET /check, or one line of GET /list/{id}/results).
 *
 * While the status is PENDING, the result fields keep their default values
 * ("" for strings, false for booleans).
 *
 * @see https://api.oxibounce.com/doc/#/check/get_check
 */
export class EmailCheckResult extends EmailCheck {
  /** The tests indicate that the address is valid and works. */
  static readonly RESULT_OK = "OK";
  /** The address does not work (or no longer works), or is classified as dangerous. */
  static readonly RESULT_KO = "KO";
  /**
   * Impossible to know whether the address works without really sending a message
   * (see `reason`, e.g. `REASON_ACCEPT_ALL`). The API sends "NOTSURE" (without underscore).
   */
  static readonly RESULT_NOTSURE = "NOTSURE";
  /** List results only: the line of the file was empty. */
  static readonly RESULT_EMPTY = "EMPTY";
  /** List results only: the list was stopped before this address was checked. */
  static readonly RESULT_CANCELED = "CANCELED";

  /** The address is valid. */
  static readonly REASON_OK = "OK";
  /** The server accepts every address of the domain, even invented ones (result NOTSURE, the address can be used). */
  static readonly REASON_ACCEPT_ALL = "ACCEPT_ALL";
  /** The recipient server says that the mailbox does not exist. */
  static readonly REASON_DOES_NOT_EXIST = "ERR_DOESNOTEXIST";
  /** The domain has no mail server. */
  static readonly REASON_NO_MX = "ERR_NO_MX";
  /** The address has an invalid format. */
  static readonly REASON_INVALID_FORMAT = "ERR_INVALID_FORMAT";
  /** Disposable address. */
  static readonly REASON_DISPOSABLE = "ERR_DISPOSABLE";
  /** Prefix of the codes of dangerous addresses (ERR_DONOTSEND_1, ERR_DONOTSEND_99…): do not send. */
  static readonly REASON_DO_NOT_SEND_PREFIX = "ERR_DONOTSEND_";
  /** The mail server of the domain is known as dangerous. */
  static readonly REASON_MX_LISTED = "ERR_MX_LISTED";
  /** Domain known to trap unsolicited emails. */
  static readonly REASON_SVD = "ERR_SVD";
  /** The recipient server did not answer our check. */
  static readonly REASON_BL = "ERR_BL";
  /** The server delays its answer on purpose (greylisting): the address is probably valid. */
  static readonly REASON_GREYLIST = "ERR_GREYLIST";
  /** The server refuses that its addresses are checked. */
  static readonly REASON_CANT_CHECK_ONLINE = "ERR_CANTCHECKONLINE";
  /** The server did not answer in time. */
  static readonly REASON_TIMEOUT = "ERR_TIMEOUT";
  /** Connection to the server impossible. */
  static readonly REASON_CONNECTION = "ERR_CNX";
  /** The server closed the connection before the end of the check. */
  static readonly REASON_DISCONNECTED = "ERR_DISCONNECTED";
  /** The tests could not conclude. */
  static readonly REASON_NO_RESULT = "ERR_NORESULT";
  /** A previous sending to this address already bounced. */
  static readonly REASON_BOUNCE = "ERR_BOUNCE";
  /** Temporary bounce (mailbox full, server unavailable). */
  static readonly REASON_SOFT_BOUNCE = "ERR_SOFTBOUNCE";
  /** Bounce of unknown cause. */
  static readonly REASON_UNKNOWN_BOUNCE = "ERR_UNKNOWN_BOUNCE";
  /** No test server was available. */
  static readonly REASON_NO_SERVER_AVAILABLE = "ERR_NOSERVERAVAILABLE";
  /** Internal error on OxiBounce side: the address was not judged. */
  static readonly REASON_INTERNAL = "ERR_INTERNAL";
  /** Prefix of the internal error codes (SYSERR_CANTCHECKONLINE, SYSERR_DISCONNECTED…). */
  static readonly REASON_SYSTEM_ERROR_PREFIX = "SYSERR_";
  /** List results only: the list was stopped before this address was checked. */
  static readonly REASON_CANCELED = "CANCELED";
  /** List results only: empty line. */
  static readonly REASON_EMPTY = "EMPTY";

  /**
   * Result of the test: `RESULT_OK`, `RESULT_KO` or `RESULT_NOTSURE` (list results can also be
   * `RESULT_EMPTY` or `RESULT_CANCELED`). "" while the test is PENDING. See `reason` for details.
   *
   * - OK: the various tests performed by OxiBounce indicate that the address is valid and works.
   * - KO: the address does not work (or no longer works) and cannot receive messages. Also
   *   returned when the address is classified as "dangerous" (see `reason`).
   * - NOTSURE: the tests cannot tell whether the address works without a real sending.
   *   `reason` tells why.
   */
  readonly result: string;
  /** The domain of the address. */
  readonly domain: string;
  /**
   * The address is a disposable address. Disposable addresses can be dangerous because they are
   * not necessarily associated with a single recipient (it is sometimes enough to know the address
   * to read its content). Never send confidential information to such addresses.
   */
  readonly isDisposable: boolean;
  /** The address has a valid format. */
  readonly isFormatValid: boolean;
  /** The address is a "free" address, not associated with a particular company. */
  readonly isFreemail: boolean;
  /**
   * The address or its domain is identified as potentially dangerous. It is strongly recommended
   * not to send to these addresses, to preserve your reputation.
   */
  readonly isRisky: boolean;
  /**
   * The address seems to belong to a robot rather than a person or a department.
   * Spamtraps hide behind some of these addresses: be very careful.
   */
  readonly isRobot: boolean;
  /** The address is that of a department of a company, or a generic address (contact@…). */
  readonly isRole: boolean;
  /** The email system of the owner of the address, when identified (e.g. "Microsoft"), else "". */
  readonly mailSystem: string;
  /**
   * The detailed reason of the result (see the `REASON_*` constants), e.g. "ACCEPT_ALL"
   * (domain that accepts every address), "ERR_DOESNOTEXIST", "ERR_NO_MX"…
   * Full list: https://faq.oxemis.com/en/faq/oxibounce/documentation-oxibounce-return-codes
   */
  readonly reason: string;
  /**
   * For an invalid address, a suggested correction (gmial.com → gmail.com for example), else "".
   * To be used with caution, after a manual validation.
   */
  readonly suggestion: string;

  constructor(data: EmailCheckResultData = {}) {
    super(data);
    this.result = (data.result ?? "").trim().toUpperCase();
    this.domain = data.domain ?? "";
    this.isDisposable = data.isDisposable ?? false;
    this.isFormatValid = data.isFormatValid ?? false;
    this.isFreemail = data.isFreemail ?? false;
    this.isRisky = data.isRisky ?? false;
    this.isRobot = data.isRobot ?? false;
    this.isRole = data.isRole ?? false;
    this.mailSystem = data.mailSystem ?? "";
    this.reason = data.reason ?? "";
    this.suggestion = data.suggestion ?? "";
  }
}

/** Keys of each result field, in the answer of GET /check and in the lines of list results. */
const DETAIL_KEYS = {
  domain: ["Domain"],
  isDisposable: ["IsDisposable"],
  isFormatValid: ["IsFormatValid"],
  isFreemail: ["IsFreemail"],
  isRisky: ["IsRisky"],
  isRobot: ["IsRobot"],
  isRole: ["IsRole"],
  mailSystem: ["MailSystem", "ResultMailSystem"],
  reason: ["Reason", "ResultDetail"],
  suggestion: ["Suggestion"],
} as const;

/**
 * @internal Builds an EmailCheckResult from the JSON answer of the API.
 *
 * The details are in the "ResultDetails" sub-object; every field is optional, and the
 * sub-object itself may be null (duplicates of a list) or partial (lines rejected at import).
 */
export function emailCheckResultFromApi(raw: unknown): EmailCheckResult {
  const top = fields(raw);
  const detailsRaw = read(top, "ResultDetails", "ResultDetail");
  const details: Fields = isObject(detailsRaw) ? fields(detailsRaw) : {};

  const pick = (keys: readonly string[]): unknown => {
    const inDetails = read(details, ...keys);
    if (inDetails !== undefined && inDetails !== null) {
      return inDetails;
    }
    // Same field at the top level (tolerance)
    const atTop = keys.filter((k) => k !== "ResultDetail");
    return atTop.length > 0 ? read(top, ...atTop) : undefined;
  };

  return new EmailCheckResult({
    id: toInt(read(top, "ID")),
    email: toStr(read(top, "Email")),
    status: toCode(read(top, "Status")),
    result: toCode(read(top, "Result")),
    domain: toStr(pick(DETAIL_KEYS.domain)),
    isDisposable: toBool(pick(DETAIL_KEYS.isDisposable)),
    isFormatValid: toBool(pick(DETAIL_KEYS.isFormatValid)),
    isFreemail: toBool(pick(DETAIL_KEYS.isFreemail)),
    isRisky: toBool(pick(DETAIL_KEYS.isRisky)),
    isRobot: toBool(pick(DETAIL_KEYS.isRobot)),
    isRole: toBool(pick(DETAIL_KEYS.isRole)),
    mailSystem: toStr(pick(DETAIL_KEYS.mailSystem)),
    reason: toStr(pick(DETAIL_KEYS.reason)),
    suggestion: toStr(pick(DETAIL_KEYS.suggestion)),
  });
}
