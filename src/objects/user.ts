import { fields, read, toCalendarDay, toInt, toStr } from "../mapping.ts";

/** Properties of a {@link User}. */
export interface UserData {
  email?: string;
  credits?: number;
  creditsValidBefore?: string | null;
}

/**
 * Your OxiBounce account, as returned by GET /user.
 *
 * @see https://api.oxibounce.com/doc/#/user
 */
export class User {
  /** Email associated with the account ("" if the account has none). */
  readonly email: string;
  /** Remaining credits (one credit = one email address checked). */
  readonly credits: number;
  /**
   * Last day of validity of your credits, **inclusive**, as "YYYY-MM-DD": the credits can still
   * be used during that whole day (Paris time) and expire the next day.
   * Null when the account has never received credits.
   */
  readonly creditsValidBefore: string | null;

  constructor(data: UserData = {}) {
    this.email = data.email ?? "";
    this.credits = data.credits ?? 0;
    this.creditsValidBefore = data.creditsValidBefore ?? null;
  }
}

/** @internal Builds a User from the JSON answer of the API. */
export function userFromApi(raw: unknown): User {
  const f = fields(raw);
  return new User({
    email: toStr(read(f, "Email")),
    credits: toInt(read(f, "Credits")),
    creditsValidBefore: toCalendarDay(read(f, "CreditsValidBefore")),
  });
}
