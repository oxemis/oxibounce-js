import assert from "node:assert/strict";
import { test } from "node:test";

import { User } from "../src/index.ts";
import { harness, json } from "./helpers.ts";

test("GET /user", async () => {
  const h = harness([json({ Email: "me@example.com", Credits: 1250, CreditsValidBefore: "2026-12-31" })]);
  const user = await h.client.userAPI.getUser();

  assert.equal(h.requests[0]!.method, "GET");
  assert.equal(h.requests[0]!.url.pathname, "/user");
  assert.ok(user instanceof User);
  assert.equal(user.email, "me@example.com");
  assert.equal(user.credits, 1250);
  assert.equal(user.creditsValidBefore, "2026-12-31", "Dernier jour inclus, sans fuseau implicite");
  assert.deepEqual(JSON.parse(JSON.stringify(user)), { email: "me@example.com", credits: 1250, creditsValidBefore: "2026-12-31" });
});

test("CreditsValidBefore vide ou absent → null ; champs null → valeurs par défaut", async () => {
  const h = harness([
    json({ Email: "me@example.com", Credits: 0, CreditsValidBefore: "" }),
    json({ Email: null, Credits: null }),
  ]);

  assert.equal((await h.client.userAPI.getUser()).creditsValidBefore, null);

  const user = await h.client.userAPI.getUser();
  assert.equal(user.creditsValidBefore, null);
  assert.equal(user.email, "");
  assert.equal(user.credits, 0);
});

test("clés sans tenir compte de la casse, champs inconnus ignorés", async () => {
  const h = harness([json({ email: "me@example.com", CREDITS: "7", creditsvalidbefore: "2027-01-15 00:00:00", NewField: 1 })]);
  const user = await h.client.userAPI.getUser();

  assert.equal(user.email, "me@example.com");
  assert.equal(user.credits, 7);
  assert.equal(user.creditsValidBefore, "2027-01-15");
});

test("jour invalide → null", async () => {
  const h = harness([json({ CreditsValidBefore: "2026-02-30" })]);
  assert.equal((await h.client.userAPI.getUser()).creditsValidBefore, null);
});

test("réponse qui n'est pas un objet → code 666", async () => {
  const h = harness([json([1, 2])]);
  await assert.rejects(h.client.userAPI.getUser(), { code: 666, reason: "INVALID_RESPONSE" });
});
