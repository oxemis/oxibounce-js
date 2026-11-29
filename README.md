# Official OxiBounce TypeScript / JavaScript client

![MIT License](https://img.shields.io/badge/license-MIT-007EC7.svg?style=flat-square)
![Current Version](https://img.shields.io/badge/version-1.0.0-green.svg)
![Node](https://img.shields.io/badge/node-%3E%3D18-339933.svg)
![Deno](https://img.shields.io/badge/deno-2-000000.svg)

## Overview

This repository contains the official TypeScript / JavaScript client for the
[OxiBounce API](https://api.oxibounce.com/doc/). You don't need to know the API to use it:
every route is available as an `async` method that returns typed objects.

OxiBounce verifies email addresses. It checks that an address is well formed and that it
**really exists**, without sending any message. To get started, create an account on
[account.oxemis.com](https://account.oxemis.com/): free credits are offered when you open it.

The library uses only standard Web APIs (`fetch`, `FormData`, `Blob`…) and has **no dependency**:
it runs on Node.js, Deno, Bun and serverless runtimes (Supabase Edge Functions, Vercel,
Cloudflare Workers).

## Table of contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Authentication](#authentication)
- [Client options](#client-options)
- [Your account](#your-account)
- [Checking an email the best way](#checking-an-email-the-best-way)
- [Synchronous check](#synchronous-check)
- [Asynchronous check](#asynchronous-check)
- [Understanding the results](#understanding-the-results)
- [Managing lists](#managing-lists)
- [Error handling](#error-handling)
- [Pagination](#pagination)
- [Supabase Edge Functions and other serverless runtimes](#supabase-edge-functions-and-other-serverless-runtimes)
- [Links](#links)
- [Contribute / Need help?](#contribute--need-help)

## Requirements

One of:

- Node.js **18** or higher;
- Deno **2** (or 1.x with npm / JSR support);
- Bun **1** or higher;
- any runtime with the standard `fetch`, `FormData`, `Blob` and `TextEncoder` (Supabase Edge
  Functions, Vercel Functions, Cloudflare Workers…).

TypeScript types are included; TypeScript itself is not required.

This library is meant for **server-side code**: never put your API password in code that runs
in a browser.

## Installation

```bash
# Node.js
npm install @oxemis/oxibounce

# Bun
bun add @oxemis/oxibounce

# Deno (from JSR)
deno add jsr:@oxemis/oxibounce
```

With Deno, you can also import it directly, without installing it:

```ts
import { OxiBounceClient } from "jsr:@oxemis/oxibounce";
// or: import { OxiBounceClient } from "npm:@oxemis/oxibounce";
```

## Quick start

```ts
import { OxiBounceClient } from "@oxemis/oxibounce";

const client = new OxiBounceClient("your API login", "your API password");

// Check one address, waiting at most 10 seconds (10000 ms)
const results = await client.checkAPI.checkEmails("john.doe@example.com", 10000);

for (const [email, result] of Object.entries(results)) {
  console.log(`${email} : ${result.result} (${result.reason})`);
}
```

The examples of this README use ES modules and top-level `await` (Node.js with `"type": "module"`
or `.mjs` files, Deno, Bun). In CommonJS code, use `const { OxiBounceClient } = await import("@oxemis/oxibounce")`
inside an `async` function.

## Authentication

Create your API login and password in [your account](https://account.oxemis.com),
"**OxiBounce**" section, "**API — For developers**" block: "**Manage my API keys**", then
"**Create an API key**". API access is included in the price: each address checked uses one credit.

We recommend keeping them out of your code, for example in environment variables:

```bash
export OXIBOUNCE_API_LOGIN='your API login'
export OXIBOUNCE_API_PWD='your API password'
```

```ts
import { OxiBounceClient } from "@oxemis/oxibounce";

// Node.js and Bun
const client = new OxiBounceClient(process.env.OXIBOUNCE_API_LOGIN ?? "", process.env.OXIBOUNCE_API_PWD ?? "");

// Deno (run with --allow-env --allow-net=api.oxibounce.com)
// const client = new OxiBounceClient(Deno.env.get("OXIBOUNCE_API_LOGIN") ?? "", Deno.env.get("OXIBOUNCE_API_PWD") ?? "");
```

The library sends them in a standard HTTP Basic `Authorization` header. The `User-Agent`
header tells the version of the library and the runtime, e.g. `oxibounce-js/1.0.0 (Deno/2.9.8)`.

## Client options

The constructor accepts an optional third parameter:

```ts
const client = new OxiBounceClient(login, password, {
  timeout: 30000,                        // total timeout of a request, in milliseconds (default 30000, 0 = none)
  maxRetries: 3,                         // retries on "429 Too Many Requests" (default 3, Retry-After is honoured)
  userAgent: "my-app/1.0",               // appended to the User-Agent header
  baseUrl: "https://api.oxibounce.com",  // default
  fetch: myFetch,                        // a function compatible with fetch (default: the global fetch)
});
```

Unknown options throw a `TypeError`, so a typo does not go unnoticed.
All durations of the library are in milliseconds.

The `fetch` option lets you use your own HTTP stack: a proxy, logging, or simulated answers
in your tests:

```ts
const client = new OxiBounceClient("login", "password", {
  fetch: async (url, init) => {
    console.log(init.method, url);
    return fetch(url, init);
  },
});
```

All the components of a client (`userAPI`, `checkAPI`, `listAPI`) share the same settings.
`client.getLastResponse()` returns the last HTTP response (`status`, `statusText`, `headers`,
`body`), which can help debugging.

All the objects returned by the library (`User`, `EmailCheck`, `EmailCheckResult`, `EmailList`)
have read-only properties and can be serialized with `JSON.stringify()` (dates become ISO 8601 strings).

## Your account

`await client.userAPI.getUser()` returns a `User` object:

| Property | Content |
|---|---|
| `email` | Email of the account. |
| `credits` | Remaining credits (one credit = one address checked). |
| `creditsValidBefore` | **Last day of validity** of the credits, **inclusive**, as a `"YYYY-MM-DD"` string (Paris time), or `null` if the account has never received credits. The credits can be used during that whole day and expire the next day. |

```ts
import { OxiBounceClient } from "@oxemis/oxibounce";

const client = new OxiBounceClient(process.env.OXIBOUNCE_API_LOGIN ?? "", process.env.OXIBOUNCE_API_PWD ?? "");
const user = await client.userAPI.getUser();

console.log(`Account : ${user.email}`);
console.log(`Remaining credits : ${user.credits}`);

if (user.creditsValidBefore !== null) {
  console.log(`Credits valid until : ${user.creditsValidBefore} (included)`);
}
```

## Checking an email the best way

OxiBounce lets you check addresses in three ways:

- **Synchronously** (`checkEmails()`): the best choice to validate an address typed in a form.
  You set a timeout after which the method returns, so that your users are never blocked.
  The more time you allow, the better the results.
- **Asynchronously** (`runCheckAsync()` then `getCheckResultAsync()`): the best results,
  for a background worker for instance.
- **Lists** (`listAPI`): to check a whole file (thousands of addresses or more). This is much
  more efficient than checking the addresses one by one.

> **The complete validation of an email address can take time!**
>
> Many tests are carried out, some of which depend on the performance of the mail servers of
> the addresses tested. We always do our best to answer within seconds, but sometimes the
> whole test takes several minutes.
>
> **If you are limited by time, use the synchronous method with an appropriate timeout.**

Both check methods accept several addresses, as a string separated by `;` or as an array.
Batches of any size are supported: the library splits the requests for you (the API accepts
100 test IDs per call). One credit is used per address. The addresses are sent in the body of
the requests, never in the URL.

**Advanced analysis (greylisting).** Some servers delay their answer on purpose ("greylisting").
Pass `true` as the `advanced` parameter to wait for them: the result is more reliable, but
the check takes longer (up to several minutes).

## Synchronous check

```ts
import { EmailCheckResult, OxiBounceClient } from "@oxemis/oxibounce";

const client = new OxiBounceClient(process.env.OXIBOUNCE_API_LOGIN ?? "", process.env.OXIBOUNCE_API_PWD ?? "");

// Second parameter: timeout in milliseconds (0 = wait until every check is complete).
// Third parameter: advanced analysis with greylisting (optional, default false).
const results = await client.checkAPI.checkEmails("john.doe@example.com;jane.doe@example.com", 10000);

for (const result of Object.values(results)) {
  if (!result.isDone()) {
    // The timeout was reached before the end of this check
    console.log(`${result.email} : the test is still 'PENDING'.`);
    continue;
  }

  switch (result.result) {
    case EmailCheckResult.RESULT_OK:
      console.log(`${result.email} is valid!`);
      break;
    case EmailCheckResult.RESULT_KO:
      console.log(`${result.email} is invalid (${result.reason})!`);
      break;
    case EmailCheckResult.RESULT_NOTSURE:
      // The tests did not reveal whether the address is valid or not.
      // reason and the other properties (isRisky…) help you decide.
      console.log(`${result.email} is not sure (${result.reason}).`);
      break;
  }
}
```

The result is an object indexed by email address (`results["john.doe@example.com"]`).

> **What to do with "PENDING" checks (timeout reached)?**
>
> Short answer: consider them as "NOTSURE".
>
> You can also store their ID (`result.id`) and get the result later with
> `client.checkAPI.getCheckResultAsyncFromId()`.

## Asynchronous check

**Step 1: start the checks.** Keep the returned array (one `EmailCheck` per address), or the IDs.

```ts
import { OxiBounceClient } from "@oxemis/oxibounce";

const client = new OxiBounceClient(process.env.OXIBOUNCE_API_LOGIN ?? "", process.env.OXIBOUNCE_API_PWD ?? "");

// One address, several addresses separated by ";", or an array of addresses
const tests = await client.checkAPI.runCheckAsync(["john.doe@example.com", "jane.doe@example.com"]);

for (const test of tests) {
  console.log(`${test.email} → test #${test.id}`);
}
```

**Step 2: get the status and the results.** Ask again until no check is "PENDING".
Remember that a check can take minutes.

```ts
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let results;
do {
  await wait(2000);
  results = await client.checkAPI.getCheckResultAsync(tests);
} while (Object.values(results).some((result) => result.isPending()));

for (const result of Object.values(results)) {
  console.log(`${result.email} : ${result.result}`);
}
```

IDs unknown to the API are ignored: if none of them is found, the result is `{}`.

From the IDs only (for instance stored in your database):

```ts
const results = await client.checkAPI.getCheckResultAsyncFromId("19211;19212");
// getCheckResultAsync() also accepts IDs: await client.checkAPI.getCheckResultAsync([19211, 19212]);
```

## Understanding the results

`result` is one of:

| Constant | Value | Meaning |
|---|---|---|
| `EmailCheckResult.RESULT_OK` | `OK` | The tests indicate that the address is valid and works. |
| `EmailCheckResult.RESULT_KO` | `KO` | The address does not work (or no longer works), or it is classified as dangerous. |
| `EmailCheckResult.RESULT_NOTSURE` | `NOTSURE` | Impossible to know without really sending a message. `reason` tells why. |
| `EmailCheckResult.RESULT_EMPTY` | `EMPTY` | Lists only: empty line of the file. |
| `EmailCheckResult.RESULT_CANCELED` | `CANCELED` | Lists only: the list was stopped before this address was checked. |

While a check is PENDING, `result` is `""`.

`reason` gives the detailed code. The most common ones have a constant
(`EmailCheckResult.REASON_*`):

| Code | Constant | Meaning |
|---|---|---|
| `OK` | `REASON_OK` | Valid address. |
| `ACCEPT_ALL` | `REASON_ACCEPT_ALL` | The most common `NOTSURE` code: the server accepts every address, even invented ones. The address can be used, but only a real sending tells whether it exists. |
| `ERR_GREYLIST` | `REASON_GREYLIST` | The server uses greylisting; the address is probably good (see the advanced analysis). |
| `ERR_DOESNOTEXIST` | `REASON_DOES_NOT_EXIST` | The mail server says that the address does not exist. |
| `ERR_NO_MX` | `REASON_NO_MX` | The domain cannot receive emails. |
| `ERR_INVALID_FORMAT` | `REASON_INVALID_FORMAT` | Invalid format. |
| `ERR_DISPOSABLE` | `REASON_DISPOSABLE` | Disposable address. |
| `ERR_DONOTSEND_*` | `REASON_DO_NOT_SEND_PREFIX` | Dangerous address: do not send to it. |
| `ERR_TIMEOUT`, `ERR_CNX`, `ERR_BL`… | `REASON_TIMEOUT`, `REASON_CONNECTION`, `REASON_BL`… | The server could not be queried: the address could not be judged. |

```ts
if (result.reason.startsWith(EmailCheckResult.REASON_DO_NOT_SEND_PREFIX)) {
  // never send to this address
}
```

The full list is in our FAQ:
[OxiBounce return codes](https://faq.oxemis.com/en/faq/oxibounce/documentation-oxibounce-return-codes).

The other properties of `EmailCheckResult`:

| Property | Meaning |
|---|---|
| `domain` | The domain of the address. |
| `isFormatValid` | True if the address has a valid format. |
| `isDisposable` | The address is a disposable address. Disposable addresses can be dangerous because they are not necessarily associated with a single recipient (it is sometimes enough to know the address to read its content). **Never send confidential information to such addresses.** |
| `isFreemail` | The address is a "free" address, not associated with a particular company. |
| `isRisky` | The address or its domain is identified as potentially dangerous. **It is strongly recommended not to send to these addresses, to preserve your reputation.** |
| `isRobot` | The address seems to belong to a robot rather than a person or a department. **Spamtraps hide behind some of these addresses**: be very careful. |
| `isRole` | The address is that of a department or a generic address (contact@…). |
| `mailSystem` | The email system of the owner of the address, when identified (e.g. "Microsoft"). |
| `suggestion` | For an invalid address, a suggested correction (gmial.com → gmail.com for example). **To be used with caution, after a manual validation.** |
| `id`, `email`, `status` | ID of the test, address, status (`PENDING` or `DONE`, see `isDone()` and `isPending()`). |

## Managing lists

Lists are the efficient way to check many addresses: upload a file, start its analysis,
follow it, then download the results.

**Upload a list.** CSV and JSON are accepted:

- **CSV**: one address per line, or several columns separated by `,`, `;`, tab or `|`. The
  column holding the addresses is detected automatically and the header row is optional.
  Maximum size: 20 MB.
- **JSON**: an array of objects having an `email` property, e.g.
  `[{"name": "Alice", "email": "alice@example.com"}]`. Other properties are kept with the address.

`addList(content, fileName, name?)` takes the **content** of the file (a string, a `Uint8Array`,
an `ArrayBuffer`, a `Blob` / `File`, or directly an array of objects), its **file name** and,
optionally, the name of the list (default: the file name). The format is detected from the
extension of the file name (`.csv`, `.json`) or from the content. Excel files must be converted
to CSV first.

```ts
import { readFile } from "node:fs/promises";
import { OxiBounceClient } from "@oxemis/oxibounce";

const client = new OxiBounceClient(process.env.OXIBOUNCE_API_LOGIN ?? "", process.env.OXIBOUNCE_API_PWD ?? "");

// Node.js / Bun: read the file, then upload it; the third parameter (optional) names the list
const list = await client.listAPI.addList(await readFile("./customers.csv"), "customers.csv", "Customers 2026");

console.log(`List uploaded as #${list.id}`);
```

Other sources:

```ts
// Deno
await client.listAPI.addList(await Deno.readFile("./customers.csv"), "customers.csv");

// Text built by your code
await client.listAPI.addList("alice@example.com\nbob@example.com\n", "newsletter.csv");

// Objects (sent as JSON)
await client.listAPI.addList(
  [{ name: "Alice", email: "alice@example.com" }, { name: "Bob", email: "bob@example.com" }],
  "customers.json",
);

// A file received by a web handler (multipart form)
const file = (await request.formData()).get("file") as File;
await client.listAPI.addList(file, file.name);
```

**Wait for the import.** The list starts with the status `IMPORTING`, then becomes `WAITING`
(or `ERROR` if no address was found). Its counters are then available:

```ts
import { EmailList } from "@oxemis/oxibounce";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let current = list;
do {
  await wait(2000);
  // getList() returns null when the list does not exist (e.g. deleted in the meantime)
  current = (await client.listAPI.getList(list.id)) ?? list;
} while (current.status === EmailList.STATUS_IMPORTING);

console.log(`${current.nbEmails} lines, ${current.nbEmailsDuplicate} duplicates, `
  + `${current.nbEmailsEmpty} empty, ${current.nbEmailsInvalidFormat} invalid formats`);
console.log(`Cost : ${current.totalCost} credits`);
```

**Start the analysis.** The credits are used at this step. The second parameter (optional)
runs the advanced analysis with greylisting.

```ts
await client.listAPI.startList(list.id);
```

**Follow the analysis.** The status becomes `PENDING`, then `DONE`:

```ts
const progress = await client.listAPI.getList(list.id);
console.log(`List is : ${progress?.status}`); // PENDING, DONE, CANCELED…
```

| Status | Meaning |
|---|---|
| `EmailList.STATUS_IMPORTING` | The file is being imported. |
| `EmailList.STATUS_WAITING` | Ready: call `startList()`. |
| `EmailList.STATUS_PENDING` | The analysis is running. |
| `EmailList.STATUS_DONE` | The analysis is complete. |
| `EmailList.STATUS_CANCELED` | Stopped by `stopList()`. |
| `EmailList.STATUS_ERROR` | The import failed (e.g. no address found in the file). |

The other properties of `EmailList`: `id`, `name`, `createdAt`, `startedAt` and `endedAt`
(`Date`, or `null` when not started / not ended), `nbEmails`, `nbEmailsDuplicate`,
`nbEmailsEmpty`, `nbEmailsInvalidFormat` and `totalCost` (`null` while the list is importing).

**Get the results** (the list must be `DONE` or `CANCELED`). You can keep only one result
with the second parameter (`RESULT_OK`, `RESULT_KO` or `RESULT_NOTSURE`):

```ts
import { EmailCheckResult } from "@oxemis/oxibounce";

const results = await client.listAPI.getListResults(list.id);
for (const result of results) {
  console.log(`${result.email} : ${result.result} (${result.reason})`);
}

// Only the invalid addresses
const invalid = await client.listAPI.getListResults(list.id, EmailCheckResult.RESULT_KO);
```

Each result is an `EmailCheckResult`. Its `status` is `DONE` for a checked address, or
`INVALID` / `EMPTY` for a line rejected during the import. Duplicates are not returned.

**Stop or delete a list.** A list being analysed must be stopped before it can be deleted.
`startList()`, `stopList()` and `deleteList()` return nothing: they throw an `OxiBounceError`
when the action fails (`402 Not enough credit`, `400 List not in progress`…).

```ts
await client.listAPI.stopList(list.id);
await client.listAPI.deleteList(list.id);
```

Get all your lists with `await client.listAPI.getLists()` (an empty array if you have none).
List IDs can be given as numbers or strings. `getList()` returns `null` for an unknown list;
the other list methods throw an `OxiBounceError` with code 404.

## Error handling

Every error of the library is an `OxiBounceError` (a subclass of `Error`):

| Property | Content |
|---|---|
| `code` | The HTTP status (400, 401, 402, 404…), `0` for a network error, `666` (`OxiBounceError.CODE_LIBRARY`) for an error detected by the library (invalid content, invalid argument, invalid answer). |
| `message` | The message of the API, e.g. `Not enough credit`, `List already in progress`. |
| `reason` | The `Reason` sent by the API when it gives one. For an error detected by the library (code 666): `INVALID_ARGUMENT`, `INVALID_RESPONSE` or `INVALID_FILE` (constants `OxiBounceError.REASON_*`). `null` otherwise (HTTP errors, 429 included, and network errors). |
| `httpStatus` | The HTTP status, or `null` when there was no answer. |
| `responseBody` | The raw body of the answer, or `null`. |
| `details` | Additional details sent by the API, or `null`. |
| `isNetworkError` | `true` when the API could not be reached (DNS, timeout, connection refused). |
| `cause` | For network errors: the original error. |

```ts
import { OxiBounceClient, OxiBounceError } from "@oxemis/oxibounce";

const client = new OxiBounceClient(process.env.OXIBOUNCE_API_LOGIN ?? "", process.env.OXIBOUNCE_API_PWD ?? "");

try {
  await client.listAPI.startList(123456);
} catch (e) {
  if (!(e instanceof OxiBounceError)) {
    throw e;
  }
  switch (e.code) {
    case 401:
      console.log("Invalid API login or password");
      break;
    case 402:
      console.log("Not enough credits to check this list");
      break;
    case 404:
      console.log("Unknown list");
      break;
    case 0:
      console.log(`The API could not be reached: ${e.message}`);
      break;
    default:
      console.log(`Error ${e.code} : ${e.message}`);
  }
}
```

When the API answers "429 Too Many Requests", the library waits (as told by the
`Retry-After` header) and tries again, up to `maxRetries` times.

## Pagination

No route of the OxiBounce API is paginated: `getLists()` and `getListResults()` return
everything at once. For very large lists, keep in mind that the whole result is loaded in memory.

## Supabase Edge Functions and other serverless runtimes

The library only needs the standard `fetch`: it works as is in Supabase Edge Functions
(Deno), Vercel Functions and Cloudflare Workers. Keep your credentials in the secrets of the
platform, never in the code.

```ts
// supabase/functions/check-email/index.ts
// supabase secrets set OXIBOUNCE_API_LOGIN=... OXIBOUNCE_API_PWD=...
import { EmailCheckResult, OxiBounceClient } from "jsr:@oxemis/oxibounce";

const client = new OxiBounceClient(Deno.env.get("OXIBOUNCE_API_LOGIN") ?? "", Deno.env.get("OXIBOUNCE_API_PWD") ?? "");

Deno.serve(async (request) => {
  const { email } = await request.json();

  // Answer within 5 seconds: a check still pending is treated as "not sure"
  const result = (await client.checkAPI.checkEmails(email, 5000))[email];
  const valid = result !== undefined && result.result !== EmailCheckResult.RESULT_KO;

  return Response.json({ email, valid, reason: result?.reason ?? "" });
});
```

Serverless functions have a limited run time: pick a `checkEmails()` timeout that fits in it,
or use the asynchronous methods and lists.

## Links

- [OxiBounce API documentation](https://api.oxibounce.com/doc/)
- [OxiBounce FAQ](https://faq.oxemis.com/en)
- [OxiBounce return codes](https://faq.oxemis.com/en/faq/oxibounce/documentation-oxibounce-return-codes)
- [What are Accept-All emails?](https://faq.oxemis.com/en/faq/oxibounce/what-are-accept-all-emails)

## Contribute / Need help?

Feel free to ask anything, and contribute to this project.

```bash
npm install
npm test          # unit tests (no network: the HTTP answers are simulated; Node.js ≥ 22.18)
npm run check     # type checking (TypeScript, strict)
npm run build     # compiles src/ to dist/ (JavaScript + .d.ts)
```

Need help? 👉 support@oxemis.com
