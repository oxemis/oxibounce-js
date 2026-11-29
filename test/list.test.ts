import assert from "node:assert/strict";
import { test } from "node:test";

import { EmailCheck, EmailCheckResult, EmailList, OxiBounceError } from "../src/index.ts";
import { empty, error, harness, json, query } from "./helpers.ts";
import type { SentRequest } from "./helpers.ts";

/** Une liste, comme l'API la rend. */
function apiList(id: number, status = "DONE"): Record<string, unknown> {
  return {
    Name: "My list",
    ID: id,
    Status: status,
    CreatedAt: "2026-11-29 10:00:00 CET",
    StartedAt: "2026-07-01 10:05:00 CEST",
    EndedAt: null,
    NbEmails: 100,
    NbEmails_Empty: 2,
    NbEmails_Duplicate: 3,
    NbEmails_InvalidFormat: 5,
    TotalCost: 90,
  };
}

function uploaded(request: SentRequest): File {
  assert.ok(request.body instanceof FormData, "Corps multipart attendu");
  const file = request.body.get("file");
  assert.ok(file instanceof Blob, "Partie « file » attendue");
  return file as File;
}

function describe(request: SentRequest): [string, string, string] {
  return [request.method, request.url.pathname, request.url.search.replace(/^\?/, "")];
}

test("GET /list", async () => {
  const h = harness([json([apiList(1), apiList(2, "WAITING")])]);
  const lists = await h.client.listAPI.getLists();

  assert.equal(h.requests[0]!.url.pathname, "/list");
  assert.equal(lists.length, 2);
  const list = lists[0]!;
  assert.ok(list instanceof EmailList);
  assert.equal(list.id, 1);
  assert.equal(list.name, "My list");
  assert.equal(list.status, EmailList.STATUS_DONE);
  assert.equal(list.createdAt.toISOString(), "2026-11-29T09:00:00.000Z", "CET = UTC+1");
  assert.equal(list.startedAt?.toISOString(), "2026-07-01T08:05:00.000Z", "CEST = UTC+2");
  assert.equal(list.endedAt, null);
  assert.equal(list.nbEmails, 100);
  assert.equal(list.nbEmailsEmpty, 2);
  assert.equal(list.nbEmailsDuplicate, 3);
  assert.equal(list.nbEmailsInvalidFormat, 5);
  assert.equal(list.totalCost, 90);
  assert.equal(lists[1]!.status, EmailList.STATUS_WAITING);
});

test("GET /list : aucune liste (404 ou 204) → tableau vide ; [] valide", async () => {
  const h = harness([error(404, "List not found"), empty(204), json([])]);

  assert.deepEqual(await h.client.listAPI.getLists(), []);
  assert.deepEqual(await h.client.listAPI.getLists(), []);
  assert.deepEqual(await h.client.listAPI.getLists(), []);
  assert.equal(h.requests.length, 3);
});

test("GET /list : les autres erreurs remontent", async () => {
  const h = harness([error(401, "Invalid credentials")]);
  await assert.rejects(h.client.listAPI.getLists(), { code: 401 });
});

test("GET /list/{id} pendant l'import", async () => {
  const h = harness([json({
    Name: "x", ID: 3, Status: "IMPORTING", CreatedAt: "2026-11-29 10:00:00 CET",
    StartedAt: null, EndedAt: null, NbEmails: null, NbEmails_Empty: null,
    NbEmails_Duplicate: null, NbEmails_InvalidFormat: null, TotalCost: null,
  })]);
  const list = await h.client.listAPI.getList(3);

  assert.equal(h.requests[0]!.url.pathname, "/list/3");
  assert.ok(list !== null);
  assert.equal(list.status, EmailList.STATUS_IMPORTING);
  assert.equal(list.nbEmails, null);
  assert.equal(list.totalCost, null);
});

test("GET /list/{id} : champs absents, dates sans fuseau (heure de Paris) ou ISO", async () => {
  const h = harness([
    json({ ID: 3 }),
    json({ ID: 4, CreatedAt: "2026-11-29 10:00:00", StartedAt: "2026-11-29T10:00:00Z", EndedAt: "2026-07-01 10:00:00 +02:00" }),
  ]);
  const list = await h.client.listAPI.getList("3");

  assert.ok(list !== null);
  assert.equal(list.name, "");
  assert.equal(list.status, "");
  assert.equal(list.createdAt.getTime(), 0);

  const dated = await h.client.listAPI.getList("4");
  assert.ok(dated !== null);
  assert.equal(dated.createdAt.toISOString(), "2026-11-29T09:00:00.000Z");
  assert.equal(dated.startedAt?.toISOString(), "2026-11-29T10:00:00.000Z");
  assert.equal(dated.endedAt?.toISOString(), "2026-07-01T08:00:00.000Z");
});

test("GET /list/{id} : liste inconnue (404) → null ; les autres erreurs remontent", async () => {
  const h = harness([error(404, "List not found"), error(401, "Invalid credentials")]);
  assert.equal(await h.client.listAPI.getList(999), null);
  await assert.rejects(h.client.listAPI.getList(999), { code: 401 });
});

test("start, stop, delete : liste inconnue → erreur 404", async () => {
  const h = harness([error(404, "List not found"), error(404, "List not found"), error(404, "List not found")]);
  await assert.rejects(h.client.listAPI.startList(999), { code: 404 });
  await assert.rejects(h.client.listAPI.stopList(999), { code: 404 });
  await assert.rejects(h.client.listAPI.deleteList(999), { code: 404 });
});

test("GET /list/{id} : id encodé dans l'URL", async () => {
  const h = harness([json(apiList(1))]);
  await h.client.listAPI.getList("1/../user");
  assert.equal(h.requests[0]!.url.pathname, "/list/1%2F..%2Fuser");
});

test("POST /list : JSON", async () => {
  const content = JSON.stringify([{ name: "Alice", email: "alice@example.com" }]);
  const h = harness([json(apiList(7, "IMPORTING"))]);
  const list = await h.client.listAPI.addList(content, "list.json");

  const request = h.requests[0]!;
  assert.equal(request.method, "POST");
  assert.equal(request.url.pathname, "/list");
  const file = uploaded(request);
  assert.equal(file.name, "list.json");
  assert.equal(file.type, "application/json");
  assert.match(await file.text(), /alice@example\.com/);
  assert.equal(list.id, 7);
});

test("POST /list : tableau d'objets envoyé en JSON", async () => {
  const h = harness([json(apiList(7, "IMPORTING"))]);
  await h.client.listAPI.addList([{ email: "alice@example.com" }], "customers.json", "Customers");

  const file = uploaded(h.requests[0]!);
  assert.equal(file.name, "Customers");
  assert.equal(file.type, "application/json");
  assert.deepEqual(JSON.parse(await file.text()), [{ email: "alice@example.com" }]);
});

test("POST /list : CSV en texte, en octets, en Blob ; nom de liste", async () => {
  const csv = "name;email\nAlice;alice@example.com\nBob;bob@example.com\n";
  const h = harness([json(apiList(8, "IMPORTING")), json(apiList(9, "IMPORTING")), json(apiList(10, "IMPORTING"))]);
  await h.client.listAPI.addList(csv, "list.csv");
  await h.client.listAPI.addList(new TextEncoder().encode(csv), "./data/list.csv", "Customers 2026");
  await h.client.listAPI.addList(new Blob([csv]), "list.CSV");

  const first = uploaded(h.requests[0]!);
  assert.equal(first.name, "list.csv");
  assert.equal(first.type, "text/csv");
  assert.equal(await first.text(), csv);
  assert.equal(uploaded(h.requests[1]!).name, "Customers 2026.csv", "Le dossier est retiré, .csv ajouté");
  assert.equal(uploaded(h.requests[2]!).name, "list.CSV");
});

test("POST /list : contenu CSV sans extension → nom en .csv", async () => {
  const h = harness([json(apiList(8, "IMPORTING"))]);
  await h.client.listAPI.addList("alice@example.com\nbob@example.com\n", "emails.txt");

  const file = uploaded(h.requests[0]!);
  assert.equal(file.name, "emails.txt.csv", "L'API n'accepte que les noms CSV en .csv");
  assert.equal(file.type, "text/csv");
});

test("POST /list : contenu JSON sans extension détecté (BOM compris)", async () => {
  const h = harness([json(apiList(8, "IMPORTING"))]);
  await h.client.listAPI.addList("﻿ [{\"email\": \"alice@example.com\"}]", "export");
  assert.equal(uploaded(h.requests[0]!).type, "application/json");
});

test("POST /list : contenus refusés par la lib, sans requête", async () => {
  const h = harness([]);
  const cases: Array<[Parameters<typeof h.client.listAPI.addList>, string]> = [
    [[JSON.stringify({ email: "alice@example.com" }), "not-an-array.json"], OxiBounceError.REASON_INVALID_FILE],
    [["[]", "empty.json"], OxiBounceError.REASON_INVALID_FILE],
    [["{oops", "broken.json"], OxiBounceError.REASON_INVALID_FILE],
    [[[], "empty"], OxiBounceError.REASON_INVALID_FILE],
    [["", "list.csv"], OxiBounceError.REASON_INVALID_FILE],
    [["a@example.com", "list.xlsx"], OxiBounceError.REASON_INVALID_FILE],
    [["a@example.com", ""], OxiBounceError.REASON_INVALID_ARGUMENT],
    [[42 as never, "list.csv"], OxiBounceError.REASON_INVALID_ARGUMENT],
  ];
  for (const [args, reason] of cases) {
    await assert.rejects(h.client.listAPI.addList(...args), (e: unknown) => {
      assert.ok(e instanceof OxiBounceError, String(args[1]));
      assert.equal(e.code, OxiBounceError.CODE_LIBRARY, String(args[1]));
      assert.equal(e.reason, reason, String(args[1]));
      return true;
    });
  }
  assert.equal(h.requests.length, 0);
});

test("POST /list : erreur de l'API (message en français)", async () => {
  const h = harness([error(400, "Le format de votre fichier est invalide")]);
  await assert.rejects(h.client.listAPI.addList("a@example.com", "list.csv"), {
    code: 400,
    message: "Le format de votre fichier est invalide",
  });
});

test("POST /list : après un 429, le fichier entier est renvoyé", async () => {
  const csv = "alice@example.com\nbob@example.com\n";
  const h = harness([empty(429, { "Retry-After": "0" }), json(apiList(8, "IMPORTING"))]);
  await h.client.listAPI.addList(csv, "list.csv");

  assert.equal(h.requests.length, 2);
  assert.equal(await uploaded(h.requests[1]!).text(), csv);
});

test("start, stop, delete", async () => {
  const ok = (): Response => json({ Code: 200, Message: "OK" });
  const h = harness([ok(), ok(), ok(), ok(), empty(204)]);

  assert.equal(await h.client.listAPI.startList("5"), undefined);
  assert.equal(await h.client.listAPI.startList(5, true), undefined);
  assert.equal(await h.client.listAPI.stopList("5"), undefined);
  assert.equal(await h.client.listAPI.deleteList("5"), undefined);
  assert.equal(await h.client.listAPI.deleteList("5"), undefined, "204 = succès");

  assert.deepEqual(describe(h.requests[0]!), ["POST", "/list/5/start", ""]);
  assert.deepEqual(describe(h.requests[1]!), ["POST", "/list/5/start", "adv=1"]);
  assert.deepEqual(describe(h.requests[2]!), ["POST", "/list/5/stop", ""]);
  assert.deepEqual(describe(h.requests[3]!), ["DELETE", "/list/5", ""]);
});

test("action : échec signalé dans un HTTP 200 → erreur", async () => {
  const h = harness([json({ Code: 400, Message: "List not in progress" })]);
  await assert.rejects(h.client.listAPI.stopList(5), { code: 400, httpStatus: 200, message: "List not in progress" });
});

test("startList : crédits insuffisants → 402", async () => {
  const h = harness([error(402, "Not enough credit")]);
  await assert.rejects(h.client.listAPI.startList("5"), { code: 402, message: "Not enough credit" });
});

test("stop / delete refusés → 400", async () => {
  const h = harness([error(400, "List not in progress"), error(400, "List in progress, please stop it first")]);
  await assert.rejects(h.client.listAPI.stopList(5), { code: 400, message: "List not in progress" });
  await assert.rejects(h.client.listAPI.deleteList(5), { code: 400 });
});

test("GET /list/{id}/results : clé Result lue, doublons écartés", async () => {
  const rows = [
    { ID: 1, Email: "ok@example.com", Status: "DONE", Result: "OK", ResultDetails: {
      Domain: "example.com", IsRole: true, IsRisky: false, IsRobot: false, IsFreemail: false,
      Suggestion: "", IsDisposable: false, Reason: "OK", IsFormatValid: true, MailSystem: "Google",
    } },
    { ID: 2, Email: "catchall@example.com", Status: "DONE", Result: "NOTSURE", ResultDetails: { Reason: "ACCEPT_ALL" } },
    { ID: 3, Email: "not-an-address", Status: "INVALID", Result: "KO", ResultDetails: { Reason: "ERR_INVALID_FORMAT" } },
    { ID: 4, Email: "ok@example.com", Status: "DUPLICATE", Result: null, ResultDetails: null },
    { ID: 5, Email: "", Status: "EMPTY", Result: "EMPTY", ResultDetails: { Reason: "EMPTY" } },
    { ID: 6, Email: "late@example.com", Status: "DONE", Result: "CANCELED", ResultDetails: { Reason: "CANCELED" } },
  ];
  const h = harness([json(apiList(5)), json(rows)]);

  const results = await h.client.listAPI.getListResults("5");

  assert.equal(h.requests[0]!.url.pathname, "/list/5");
  assert.equal(h.requests[1]!.url.pathname, "/list/5/results");
  assert.equal(h.requests[1]!.url.search, "");
  assert.equal(results.length, 5, "En PHP 2.0.0 les résultats étaient toujours vides ; le doublon n'a pas de résultat");
  assert.ok(results[0] instanceof EmailCheckResult);
  assert.equal(results[0]!.email, "ok@example.com");
  assert.equal(results[0]!.result, EmailCheckResult.RESULT_OK);
  assert.equal(results[0]!.isRole, true);
  assert.equal(results[0]!.mailSystem, "Google");
  assert.equal(results[1]!.result, EmailCheckResult.RESULT_NOTSURE);
  assert.equal(results[1]!.reason, EmailCheckResult.REASON_ACCEPT_ALL);
  assert.equal(results[2]!.status, EmailCheck.STATUS_INVALID);
  assert.equal(results[2]!.reason, EmailCheckResult.REASON_INVALID_FORMAT);
  assert.equal(results[3]!.result, EmailCheckResult.RESULT_EMPTY);
  assert.equal(results[4]!.result, EmailCheckResult.RESULT_CANCELED);
});

test("GET /list/{id}/results : filtre (NOT_SURE traduit, casse ignorée) ; [] et 204 valides", async () => {
  const h = harness([
    json(apiList(5)), json([]),
    json(apiList(5)), json([]),
    json(apiList(5, "CANCELED")), empty(204),
  ]);

  assert.deepEqual(await h.client.listAPI.getListResults("5", EmailCheckResult.RESULT_NOTSURE), []);
  assert.deepEqual(await h.client.listAPI.getListResults("5", "NOT_SURE"), []);
  assert.deepEqual(await h.client.listAPI.getListResults("5", " ko "), []);

  assert.deepEqual(query(h.requests[1]!), { filter: "NOTSURE" });
  assert.deepEqual(query(h.requests[3]!), { filter: "NOTSURE" }, "L'ancien NOT_SURE est traduit");
  assert.deepEqual(query(h.requests[5]!), { filter: "KO" });
});

test("GET /list/{id}/results : filtre invalide refusé sans requête", async () => {
  const h = harness([]);
  await assert.rejects(h.client.listAPI.getListResults("5", "MAYBE"), {
    code: OxiBounceError.CODE_LIBRARY,
    reason: OxiBounceError.REASON_INVALID_ARGUMENT,
    message: "Filter must be OK, KO or NOTSURE",
  });
  assert.equal(h.requests.length, 0);
});

test("GET /list/{id}/results : liste pas terminée", async () => {
  const h = harness([json(apiList(5, "PENDING"))]);
  await assert.rejects(h.client.listAPI.getListResults("5"), {
    code: OxiBounceError.CODE_LIBRARY,
    message: "The list must be DONE or CANCELED",
  });
  assert.equal(h.requests.length, 1);
});

test("GET /list/{id}/results : liste inconnue → 404", async () => {
  const h = harness([error(404, "List not found")]);
  await assert.rejects(h.client.listAPI.getListResults("5"), { code: 404 });
});

test("listes sérialisables par JSON.stringify (dates ISO 8601)", async () => {
  const h = harness([json(apiList(1))]);
  const serialized = JSON.parse(JSON.stringify(await h.client.listAPI.getList(1))) as Record<string, unknown>;
  assert.equal(serialized["createdAt"], "2026-11-29T09:00:00.000Z");
  assert.equal(serialized["nbEmailsInvalidFormat"], 5);
});
