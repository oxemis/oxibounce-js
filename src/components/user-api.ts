import { userFromApi } from "../objects/user.ts";
import type { User } from "../objects/user.ts";
import type { Transport } from "../transport.ts";
import { expectObject, requestJson } from "./component.ts";

/**
 * Your OxiBounce account.
 *
 * @see https://api.oxibounce.com/doc/#/user
 */
export class UserAPI {
  readonly #transport: Transport;

  /** @internal Use `client.userAPI`. */
  constructor(transport: Transport) {
    this.#transport = transport;
  }

  /**
   * Gets information about your account: email, remaining credits and
   * last day of validity of the credits (inclusive, Paris time).
   *
   * Route: GET /user — https://api.oxibounce.com/doc/#/user/get_user
   *
   * @returns Current user information.
   * @throws {OxiBounceError} 401 when the API login / password are invalid, 0 on network error.
   */
  async getUser(): Promise<User> {
    const answer = await requestJson(this.#transport, "GET", "/user");
    return userFromApi(expectObject(this.#transport, answer, "/user"));
  }
}
