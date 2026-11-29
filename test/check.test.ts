import assert from "node:assert/strict";
import { test } from "node:test";

import { EmailCheck, EmailCheckResult, MAX_POLL_FAILURES, OxiBounceError } from "../src/index.ts";
import { doneCheck, error, form, harness, json, query, range } from "./helpers.ts";

test("POST /check : adresses dans le corps du formulaire, pas dans l'URL", async () => {
  const h = harness([json([{ ID: 11, Email: "a@example.com" }, { ID: 12, Email: "b@example.com" }])]);
  const checks = await h.client.checkAPI.runCheckAsync("a@example.com; b@example.com;");

  const request = h.requests[0]!;
  assert.equal(request.method, "POST");
  assert.equal(request.url.pathname, "/check");
  assert.equal(request.url.search, "", "Aucune adresse dans l'URL");
  assert.equal(request.headers.get("Content-Type"), "application/x-www-form-urlencoded");
  assert.deepEqual(form(request), { email: "a@example.com;b@example.com" });

  assert.equal(checks.length, 2);
  assert.ok(checks[0] instanceof EmailCheck);
  assert.equal(checks[0]!.id, 11);
  assert.equal(checks[0]!.email, "a@example.com");
  assert.equal(checks[0]!.status, EmailCheck.STATUS_PENDING);
  assert.ok(checks[0]!.isPending());
});

test("POST /check : analyse avancée et tableau d'adresses", async () => {
  const h = harness([json([{ ID: 11, Email: "a@example.com" }])]);
  await h.client.checkAPI.runCheckAsync(["a@example.com", "b@example.com"], true);

  assert.deepEqual(form(h.requests[0]!), { email: "a@example.com;b@example.com", adv: "1" });
});

test("POST /check : crédits insuffisants → 400", async () => {
  const h = harness([error(400, "The analyze can't be realised. Please check the remaining credit.")]);
  await assert.rejects(h.client.checkAPI.runCheckAsync("a@example.com"), { code: 400, httpStatus: 400 });
});

test("GET /check : chaque champ est lu, NOTSURE et IsRole compris", async () => {
  const h = harness([json([
    doneCheck(11, "a@example.com", "NOTSURE", {
      Domain: "example.com",
      IsRole: true,
      IsFreemail: true,
      IsDisposable: true,
      IsRisky: true,
      IsRobot: true,
      IsFormatValid: true,
      Reason: "ACCEPT_ALL",
      MailSystem: "Microsoft",
      Suggestion: "a@example.org",
    }),
    { ID: 12, Email: "b@example.com", Status: "PENDING" },
  ])]);

  const results = await h.client.checkAPI.getCheckResultAsyncFromId("11;12");
  assert.deepEqual(query(h.requests[0]!), { id: "11;12" });

  const a = results["a@example.com"]!;
  assert.ok(a instanceof EmailCheckResult);
  assert.ok(a.isDone());
  assert.equal(a.id, 11);
  assert.equal(a.result, EmailCheckResult.RESULT_NOTSURE);
  assert.equal(EmailCheckResult.RESULT_NOTSURE, "NOTSURE", "La valeur envoyée par l'API, sans tiret bas");
  assert.equal(a.reason, EmailCheckResult.REASON_ACCEPT_ALL);
  assert.equal(a.isRole, true, "IsRole n'était jamais lu en PHP 2.0.0");
  assert.equal(a.isFreemail, true);
  assert.equal(a.isDisposable, true);
  assert.equal(a.isRisky, true);
  assert.equal(a.isRobot, true);
  assert.equal(a.isFormatValid, true);
  assert.equal(a.domain, "example.com");
  assert.equal(a.mailSystem, "Microsoft");
  assert.equal(a.suggestion, "a@example.org");

  // Une vérification en cours : rien ne plante
  const b = results["b@example.com"]!;
  assert.ok(b.isPending());
  assert.equal(b.result, "");
  assert.equal(b.reason, "");
  assert.equal(b.isRole, false);
});

test("GET /check : détails partiels ou null", async () => {
  const h = harness([json([
    { ID: 1, Email: "a@example.com", Status: "DONE", Result: "KO", ResultDetails: { Reason: "ERR_INVALID_FORMAT", Suggestion: null } },
    { ID: 2, Email: "b@example.com", Status: "DONE", Result: null, ResultDetails: null },
  ])]);

  const results = await h.client.checkAPI.getCheckResultAsyncFromId("1;2");
  assert.equal(results["a@example.com"]!.reason, "ERR_INVALID_FORMAT");
  assert.equal(results["a@example.com"]!.domain, "");
  assert.equal(results["a@example.com"]!.suggestion, "");
  assert.equal(results["b@example.com"]!.result, "");
});

test("GET /check : booléens Yes/No et anciens noms de clés (ResultDetail, ResultMailSystem)", async () => {
  const h = harness([json([{
    id: 1,
    email: "a@example.com",
    status: "done",
    result: "ok",
    resultDetail: { IsRole: "Yes", IsFreemail: "No", ResultDetail: "OK", ResultMailSystem: "Google" },
  }])]);
  const result = (await h.client.checkAPI.getCheckResultAsyncFromId(1))["a@example.com"]!;

  assert.equal(result.status, "DONE");
  assert.equal(result.result, "OK");
  assert.equal(result.isRole, true);
  assert.equal(result.isFreemail, false);
  assert.equal(result.reason, "OK");
  assert.equal(result.mailSystem, "Google");
});

test("GET /check : plus de 100 ids → paquets de 100", async () => {
  const ids = range(1, 250);
  const answers = [range(1, 100), range(101, 200), range(201, 250)]
    .map((chunk) => json(chunk.map((id) => doneCheck(id, `user${id}@example.com`))));
  const h = harness(answers);

  const results = await h.client.checkAPI.getCheckResultAsync(ids);

  assert.equal(h.requests.length, 3);
  assert.equal(query(h.requests[0]!)["id"]!.split(";").length, 100);
  assert.equal(query(h.requests[1]!)["id"]!.split(";").length, 100);
  assert.equal(query(h.requests[2]!)["id"]!.split(";").length, 50);
  assert.equal(Object.keys(results).length, 250);
});

test("GET /check : ids en double envoyés une fois", async () => {
  const h = harness([json([doneCheck(1, "a@example.com")])]);
  await h.client.checkAPI.getCheckResultAsyncFromId("1;1; 1");
  assert.deepEqual(query(h.requests[0]!), { id: "1" });
});

test("GET /check : un paquet introuvable (404) n'empêche pas les autres", async () => {
  const h = harness([
    json(range(1, 100).map((id) => doneCheck(id, `user${id}@example.com`))),
    error(404, "Can't find the requested tests ids"),
  ]);

  const results = await h.client.checkAPI.getCheckResultAsyncFromId(range(1, 101).join(";"));
  assert.equal(Object.keys(results).length, 100);
});

test("GET /check : aucun id trouvé (404) → {}", async () => {
  const notFound = (): Response => error(404, "Can't find the requested tests ids");
  const h = harness([notFound, notFound, notFound]);
  assert.deepEqual(await h.client.checkAPI.getCheckResultAsyncFromId("999"), {});
  assert.deepEqual(await h.client.checkAPI.getCheckResultAsync(range(1, 150)), {});
  assert.equal(h.requests.length, 3);
});

test("GET /check : les autres erreurs remontent", async () => {
  const h = harness([error(401, "Invalid credentials")]);
  await assert.rejects(h.client.checkAPI.getCheckResultAsyncFromId("1"), (e: unknown) => {
    assert.ok(e instanceof OxiBounceError);
    assert.equal(e.code, 401);
    return true;
  });
});

test("GET /check : aucun id → l'API répond son erreur", async () => {
  const h = harness([error(400, "Missing parameter : id")]);
  await assert.rejects(h.client.checkAPI.getCheckResultAsyncFromId(""), { code: 400 });
  assert.deepEqual(query(h.requests[0]!), { id: "" });
});

test("GET /check : une adresse « __proto__ » reste une clé ordinaire", async () => {
  const h = harness([json([doneCheck(1, "__proto__")])]);
  const results = await h.client.checkAPI.getCheckResultAsyncFromId("1");
  assert.ok(Object.prototype.hasOwnProperty.call(results, "__proto__"));
  assert.equal(results["__proto__"]!.id, 1);
});

test("getCheckResultAsync accepte des EmailCheck", async () => {
  const h = harness([
    json([{ ID: 5, Email: "a@example.com" }]),
    json([doneCheck(5, "a@example.com")]),
  ]);
  const checks = await h.client.checkAPI.runCheckAsync("a@example.com");
  const results = await h.client.checkAPI.getCheckResultAsync(checks);

  assert.deepEqual(query(h.requests[1]!), { id: "5" });
  assert.equal(results["a@example.com"]!.result, EmailCheckResult.RESULT_OK);
});

test("checkEmails interroge chaque seconde jusqu'à la fin", async () => {
  const h = harness([
    json([{ ID: 1, Email: "a@example.com" }]),
    json([{ ID: 1, Email: "a@example.com", Status: "PENDING" }]),
    json([doneCheck(1, "a@example.com", "KO", { Reason: "ERR_DOESNOTEXIST" })]),
  ]);

  const results = await h.client.checkAPI.checkEmails("a@example.com", 0, true);

  assert.deepEqual(form(h.requests[0]!), { email: "a@example.com", adv: "1" });
  assert.deepEqual(h.sleeps, [1000, 1000]);
  assert.equal(results["a@example.com"]!.result, EmailCheckResult.RESULT_KO);
  assert.equal(results["a@example.com"]!.reason, EmailCheckResult.REASON_DOES_NOT_EXIST);
});

test("checkEmails s'arrête au délai", async () => {
  const pending = (): Response => json([{ ID: 1, Email: "a@example.com", Status: "PENDING" }]);
  const h = harness([json([{ ID: 1, Email: "a@example.com" }]), pending, pending, pending]);

  const results = await h.client.checkAPI.checkEmails("a@example.com", 2000);

  assert.equal(h.requests.length, 3, "Un POST, puis un GET par seconde jusqu'au délai");
  assert.equal(results["a@example.com"]!.status, EmailCheck.STATUS_PENDING);
});

test("checkEmails continue d'attendre après un échec passager", async () => {
  const h = harness([
    json([{ ID: 1, Email: "a@example.com" }]),
    error(502, "Bad gateway"),
    new TypeError("fetch failed"),
    json([doneCheck(1, "a@example.com", "OK")]),
  ]);

  const results = await h.client.checkAPI.checkEmails("a@example.com", 60000);

  assert.deepEqual(h.sleeps, [1000, 1000, 1000], "Une interrogation par seconde, échecs compris");
  assert.equal(results["a@example.com"]!.result, EmailCheckResult.RESULT_OK);
});

test("checkEmails s'arrête sur une erreur du client (4xx)", async () => {
  const h = harness([json([{ ID: 1, Email: "a@example.com" }]), error(401, "Unauthorized")]);

  await assert.rejects(h.client.checkAPI.checkEmails("a@example.com", 60000), (e: unknown) => e instanceof OxiBounceError && e.httpStatus === 401);
});

test("checkEmails abandonne après trop d'échecs consécutifs", async () => {
  const failures = range(1, MAX_POLL_FAILURES).map(() => error(503, "Unavailable"));
  const h = harness([json([{ ID: 1, Email: "a@example.com" }]), ...failures]);

  await assert.rejects(h.client.checkAPI.checkEmails("a@example.com"), (e: unknown) => e instanceof OxiBounceError && e.httpStatus === 503);
  assert.equal(h.sleeps.length, MAX_POLL_FAILURES);
});

test("checkEmails avec plus de 100 adresses", async () => {
  const emails = range(1, 150).map((i) => `user${i}@example.com`);
  const h = harness([
    json(range(1, 150).map((i) => ({ ID: i, Email: `user${i}@example.com` }))),
    json(range(1, 100).map((i) => doneCheck(i, `user${i}@example.com`))),
    json(range(101, 150).map((i) => doneCheck(i, `user${i}@example.com`))),
  ]);

  const results = await h.client.checkAPI.checkEmails(emails);

  assert.equal(Object.keys(results).length, 150);
  assert.equal(h.requests.length, 3);
});

test("checkEmails : réponse 204 de POST /check → aucun résultat, aucune attente", async () => {
  const h = harness([new Response(null, { status: 204 })]);
  assert.deepEqual(await h.client.checkAPI.checkEmails("a@example.com"), {});
  assert.deepEqual(h.sleeps, []);
});

test("résultats sérialisables par JSON.stringify", async () => {
  const h = harness([json([doneCheck(1, "a@example.com")])]);
  const results = await h.client.checkAPI.getCheckResultAsyncFromId("1");
  const serialized = JSON.parse(JSON.stringify(results)) as Record<string, Record<string, unknown>>;
  assert.equal(serialized["a@example.com"]!["result"], "OK");
  assert.equal(serialized["a@example.com"]!["isFormatValid"], true);
});
