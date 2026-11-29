import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { OxiBounceClient, OxiBounceError, VERSION } from "../src/index.ts";
import { empty, error, harness, json } from "./helpers.ts";

test("authentification Basic standard et User-Agent", async () => {
  const h = harness([json({ Email: "me@example.com", Credits: 1 })], { userAgent: "my-app/1.0" });
  await h.client.userAPI.getUser();

  const request = h.requests[0]!;
  assert.equal(request.headers.get("Authorization"), "Basic " + btoa("login:password"));
  assert.equal(h.client.getAuth(), btoa("login:password"));
  assert.equal(request.headers.get("User-Agent"), `oxibounce-js/${VERSION} (${navigator.userAgent}) my-app/1.0`);
  assert.match(navigator.userAgent, /^Node\.js\//);
  assert.equal(request.headers.get("Accept"), "application/json");
  assert.equal(request.url.toString(), "https://api.oxibounce.com/user");
});

test("identifiants non ASCII encodés en UTF-8", () => {
  const client = new OxiBounceClient("élise", "mot-de-passe-€", { fetch: async () => json({}) });
  const decoded = new TextDecoder().decode(Uint8Array.from(atob(client.getAuth()), (c) => c.charCodeAt(0)));
  assert.equal(decoded, "élise:mot-de-passe-€");
});

test("User-Agent sans navigator → JavaScript", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: undefined, configurable: true, writable: true });
  try {
    const client = new OxiBounceClient("l", "p", { fetch: async () => json({}), userAgent: "x/1" });
    assert.equal(client.getUserAgent(), `oxibounce-js/${VERSION} (JavaScript) x/1`);
  } finally {
    if (descriptor !== undefined) {
      Object.defineProperty(globalThis, "navigator", descriptor);
    }
  }
});

test("Reason de l'API repris dans l'erreur", async () => {
  const h = harness([json({ Code: 400, Message: "Bad", Reason: "SOME_REASON" }, 400)]);
  await assert.rejects(h.client.userAPI.getUser(), { code: 400, reason: "SOME_REASON", isNetworkError: false });
});

test("option baseUrl", async () => {
  const h = harness([json({ Email: "me@example.com" })], { baseUrl: "http://localhost:8080/" });
  await h.client.userAPI.getUser();

  assert.equal(h.client.getBaseUrl(), "http://localhost:8080");
  assert.equal(h.requests[0]!.url.toString(), "http://localhost:8080/user");
});

test("option inconnue refusée, option undefined acceptée", () => {
  assert.throws(() => new OxiBounceClient("l", "p", { timout: 3 } as never), TypeError);
  assert.doesNotThrow(() => new OxiBounceClient("l", "p", { baseUrl: undefined, fetch: async () => json({}) }));
});

test("les composants partagent le transport ; dernière réponse disponible", async () => {
  const h = harness([json({ Email: "me@example.com" }), json([])]);
  await h.client.userAPI.getUser();
  await h.client.listAPI.getLists();

  assert.equal(h.requests.length, 2);
  const last = h.client.getLastResponse();
  assert.equal(last?.status, 200);
  assert.equal(last?.body, "[]");
});

test("erreur de l'API → OxiBounceError avec ses détails", async () => {
  const h = harness([json({ Code: 400, Message: "Too many ids to check. Maximum is 100", DebugDetails: "x" }, 400)]);

  await assert.rejects(h.client.checkAPI.getCheckResultAsyncFromId("1"), (e: unknown) => {
    assert.ok(e instanceof OxiBounceError);
    assert.equal(e.name, "OxiBounceError");
    assert.equal(e.code, 400);
    assert.equal(e.httpStatus, 400);
    assert.equal(e.message, "Too many ids to check. Maximum is 100");
    assert.equal(e.reason, null, "Pas de Reason dans la réponse");
    assert.equal(e.details, "x");
    assert.match(e.responseBody ?? "", /Too many ids/);
    assert.equal(e.isNetworkError, false);
    return true;
  });
});

test("erreur non JSON → message HTTP", async () => {
  const h = harness([new Response("<html>Bad gateway</html>", { status: 502, statusText: "Bad Gateway" })]);

  await assert.rejects(h.client.userAPI.getUser(), (e: unknown) => {
    assert.ok(e instanceof OxiBounceError);
    assert.equal(e.code, 502);
    assert.equal(e.message, "HTTP 502 Bad Gateway");
    assert.equal(e.responseBody, "<html>Bad gateway</html>");
    return true;
  });
});

test("erreur réseau → OxiBounceError code 0, cause d'origine", async () => {
  const cause = new TypeError("fetch failed");
  const h = harness([cause]);

  await assert.rejects(h.client.userAPI.getUser(), (e: unknown) => {
    assert.ok(e instanceof OxiBounceError);
    assert.equal(e.code, 0);
    assert.equal(e.httpStatus, null);
    assert.equal(e.reason, null);
    assert.equal(e.cause, cause);
    assert.equal(e.isNetworkError, true);
    assert.match(e.message, /Unable to reach the OxiBounce API: fetch failed/);
    return true;
  });
});

test("délai dépassé → erreur réseau", async () => {
  const fetch = (_input: string, init: RequestInit): Promise<Response> =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  const client = new OxiBounceClient("l", "p", { fetch, timeout: 50 });

  await assert.rejects(client.userAPI.getUser(), (e: unknown) => {
    assert.ok(e instanceof OxiBounceError);
    assert.equal(e.isNetworkError, true);
    assert.match(e.message, /timeout after 50 ms/);
    return true;
  });
});

test("429 relancé en respectant Retry-After", async () => {
  const h = harness([
    empty(429, { "Retry-After": "2" }),
    empty(429),
    json({ Email: "me@example.com", Credits: 3 }),
  ]);

  assert.equal((await h.client.userAPI.getUser()).credits, 3);
  assert.equal(h.requests.length, 3);
  assert.deepEqual(h.sleeps, [2000, 2000], "Retry-After : 2 s, puis 2 s (2e essai, sans en-tête)");
});

test("429 : Retry-After en date HTTP, plafonné à 60 s", async () => {
  const later = new Date(Date.now() + 3600_000).toUTCString();
  const h = harness([empty(429, { "Retry-After": later }), empty(429, { "Retry-After": "120" }), json({ Credits: 1 })]);
  await h.client.userAPI.getUser();
  assert.deepEqual(h.sleeps, [60_000, 60_000]);
});

test("429 : abandon après maxRetries", async () => {
  const h = harness([empty(429, { "Retry-After": "0" }), empty(429, { "Retry-After": "0" })], { maxRetries: 1 });

  await assert.rejects(h.client.userAPI.getUser(), (e: unknown) => {
    assert.ok(e instanceof OxiBounceError);
    assert.equal(e.code, 429);
    assert.equal(e.reason, null);
    assert.equal(e.isNetworkError, false);
    return true;
  });
  assert.equal(h.requests.length, 2);
});

test("réponse qui n'est pas du JSON → code 666", async () => {
  const h = harness([new Response("not json", { status: 200 })]);

  await assert.rejects(h.client.userAPI.getUser(), (e: unknown) => {
    assert.ok(e instanceof OxiBounceError);
    assert.equal(e.code, OxiBounceError.CODE_LIBRARY);
    assert.equal(e.reason, OxiBounceError.REASON_INVALID_RESPONSE);
    assert.equal(e.httpStatus, 200);
    assert.equal(e.responseBody, "not json");
    return true;
  });
});

test("OxiBounceError construit à la main", () => {
  const e = new OxiBounceError("message", { code: 12 });
  assert.equal(e.code, 12);
  assert.equal(e.reason, null);
  assert.equal(e.httpStatus, null);
  assert.ok(e instanceof Error);
});

test("fetch global utilisé par défaut", async () => {
  const original = globalThis.fetch;
  let called = "";
  globalThis.fetch = (async (input: string | URL | Request) => {
    called = String(input);
    return json({ Credits: 5 });
  }) as typeof fetch;
  try {
    const client = new OxiBounceClient("l", "p");
    assert.equal((await client.userAPI.getUser()).credits, 5);
    assert.equal(called, "https://api.oxibounce.com/user");
  } finally {
    globalThis.fetch = original;
  }
});

test("versions identiques dans package.json, jsr.json et VERSION", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  const jsr = JSON.parse(readFileSync(new URL("../jsr.json", import.meta.url), "utf8")) as { version: string };
  assert.equal(pkg.version, VERSION);
  assert.equal(jsr.version, VERSION);
});

test("erreur 401", async () => {
  const h = harness([error(401, "Invalid credentials")]);
  await assert.rejects(h.client.userAPI.getUser(), { code: 401, message: "Invalid credentials" });
});
