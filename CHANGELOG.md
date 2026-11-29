# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-11-29

First version of the TypeScript / JavaScript client, with the same coverage as the PHP
library ([oxemis/oxibounce](https://github.com/oxemis/oxibounce-php) 2.1.0).

### Added

- `checkEmails()` keeps waiting when a poll fails for a transient reason (network error, timeout, 429, 5xx):
  the next poll tries again, up to `MAX_POLL_FAILURES` (5) consecutive failures. A 4xx error still ends the
  wait at once, and if nothing could be read before the timeout, the last error is thrown.
- `OxiBounceClient` with three components sharing one HTTP transport:
  - `userAPI.getUser()` (GET /user);
  - `checkAPI.runCheckAsync()` (POST /check), `getCheckResultAsync()` and
    `getCheckResultAsyncFromId()` (GET /check), `checkEmails()` (check and wait, with a timeout in milliseconds);
  - `listAPI.getLists()`, `getList()`, `addList()`, `startList()`, `stopList()`, `deleteList()`
    and `getListResults()` (all the /list routes).
- Objects with read-only properties, serializable with `JSON.stringify()`: `User`,
  `EmailCheck`, `EmailCheckResult`, `EmailList`.
- Constants: `EmailCheck.STATUS_*`, `EmailCheckResult.RESULT_*` and `REASON_*`,
  `EmailList.STATUS_*`, `OxiBounceError.REASON_*` (errors detected by the library) and
  `CODE_LIBRARY`, `MAX_CHECK_IDS`, `VERSION`…
- `OxiBounceError`, the only error thrown by the library: `code`, `httpStatus`, `reason`,
  `details`, `responseBody`, `isNetworkError`, `cause`. `reason` is the `Reason` of the API when it
  gives one, `INVALID_ARGUMENT` / `INVALID_RESPONSE` / `INVALID_FILE` for an error detected by the
  library (code 666), `null` otherwise.
- `startList()`, `stopList()` and `deleteList()` return `Promise<void>` and throw on failure.
- `getList()` returns `null` for an unknown list (404); the other list methods throw.
- Collections are always arrays or objects, empty when there is nothing (`getLists()` and
  `getCheckResultAsync()` when the API answers 404 / 204).
- User-Agent `oxibounce-js/1.0.0 (<runtime>)`, the runtime being `navigator.userAgent`
  (`Node.js/22`, `Deno/2.9.8`, `Bun/1.2.0`…) or `JavaScript`.
- Client options: `baseUrl`, `timeout` (milliseconds, default 30000), `maxRetries`, `userAgent`, `fetch`.
  All durations of the library are in milliseconds.
- Automatic retry on "429 Too Many Requests", honouring the `Retry-After` header.
- `client.getLastResponse()`: last HTTP response (status, headers, body).
- Runs on Node.js ≥ 18, Deno, Bun and serverless runtimes: standard Web APIs only, no dependency.
  Published on npm and JSR as `@oxemis/oxibounce`.

### Behaviour of the API taken into account

These points were bugs of the PHP library up to 2.0.0; this library handles them from the start.

- `EmailCheckResult.RESULT_NOTSURE` is `"NOTSURE"`, the value really sent by the API (not
  `"NOT_SURE"`). The `getListResults()` filter accepts `OK`, `KO` and `NOTSURE` in any case
  (the legacy `"NOT_SURE"` is translated).
- The results of a list are read from the `Result` key, and `isRole` is read.
- Partial or null result details (lines rejected at import, duplicates) give default values.
- Batches of more than 100 test IDs are split (GET /check accepts 100 IDs per call); a batch
  of unknown IDs (404) does not hide the results of the other batches.
- `getLists()` returns an empty array when the account has no list (the API answers 404 or 204).
- A valid but empty JSON answer (`[]`) and a 204 answer are not errors.
- The addresses checked by `runCheckAsync()` and `checkEmails()` are sent in the body of the
  request, not in the URL.
- Network errors and timeouts become an `OxiBounceError` (code 0, original error in `cause`).
