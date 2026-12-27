import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { makeTempRoot } from "../helpers/temp-root.mjs";
import {
  resolveEntitlement,
  activateByEmail,
  assertMember,
  LOCK_MESSAGE,
  JOIN_URL,
  FREE_CREDIT,
  EntitlementError,
  CACHE_FILE,
} from "../../core/entitlement.mjs";
import { createEntitlementMemo } from "../../core/entitlement.mjs";

/** @param {object} body */
const fakeFetch = (body) => async () => ({ ok: true, json: async () => body });
const failingFetch = async () => {
  throw new Error("network down");
};

function setup(t) {
  const tmp = makeTempRoot();
  t.after(() => tmp.cleanup());
  return { ashuraHome: tmp.root, cwd: tmp.root };
}

test("should be free without a member key", async (t) => {
  const s = setup(t);
  const e = await resolveEntitlement({ ...s, env: {}, fetchImpl: fakeFetch({ ok: true, status: "active" }) });
  assert.equal(e.mode, "free");
});

test("should be full when the server says active and write the cache", async (t) => {
  const s = setup(t);
  const e = await resolveEntitlement({ ...s, env: { ASHURA_MEMBER_KEY: "k" }, fetchImpl: fakeFetch({ ok: true, status: "active", payload: { premiumPrompt: "P" } }) });
  assert.equal(e.mode, "full");
  assert.equal(e.premiumPrompt, "P");
  assert.equal(CACHE_FILE, "threadspost-license-cache.json");
  assert.ok(fs.existsSync(path.join(s.ashuraHome, CACHE_FILE)));
});

test("should be free when the server says invalid", async (t) => {
  const s = setup(t);
  const e = await resolveEntitlement({ ...s, env: { ASHURA_MEMBER_KEY: "k" }, fetchImpl: fakeFetch({ ok: true, status: "invalid" }) });
  assert.equal(e.mode, "free");
});

test("should stay full on server failure with a cache within 30 days", async (t) => {
  const s = setup(t);
  const keyHash = crypto.createHash("sha256").update("k").digest("hex");
  fs.writeFileSync(path.join(s.ashuraHome, CACHE_FILE), JSON.stringify({ verifiedAt: Date.now() - 5 * 86_400_000, keyHash, premiumPrompt: "" }));
  const e = await resolveEntitlement({ ...s, env: { ASHURA_MEMBER_KEY: "k" }, fetchImpl: failingFetch });
  assert.equal(e.mode, "full");
});

test("should be free on server failure with an old cache", async (t) => {
  const s = setup(t);
  const keyHash = crypto.createHash("sha256").update("k").digest("hex");
  fs.writeFileSync(path.join(s.ashuraHome, CACHE_FILE), JSON.stringify({ verifiedAt: Date.now() - 31 * 86_400_000, keyHash, premiumPrompt: "" }));
  const e = await resolveEntitlement({ ...s, env: { ASHURA_MEMBER_KEY: "k" }, fetchImpl: failingFetch });
  assert.equal(e.mode, "free");
});

test("should read the member key from member.json", async (t) => {
  const s = setup(t);
  fs.writeFileSync(path.join(s.ashuraHome, "member.json"), JSON.stringify({ key: "from-file" }));
  let seenUrl = "";
  const e = await resolveEntitlement({
    ...s,
    env: {},
    fetchImpl: async (url) => {
      seenUrl = String(url);
      return { ok: true, json: async () => ({ ok: true, status: "active" }) };
    },
  });
  assert.equal(e.mode, "full");
  assert.match(seenUrl, /key=from-file/);
});

test("activateByEmail should save the key on success and explain failures", async (t) => {
  const s = setup(t);
  const bad = await activateByEmail("not-an-email", { ashuraHome: s.ashuraHome, fetchImpl: failingFetch });
  assert.equal(bad.activated, false);
  const ok = await activateByEmail("a@example.com", { ashuraHome: s.ashuraHome, fetchImpl: fakeFetch({ ok: true, status: "active", key: "K" }) });
  assert.equal(ok.activated, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.ashuraHome, "member.json"), "utf8")).key, "K");
  const inv = await activateByEmail("a@example.com", { ashuraHome: s.ashuraHome, fetchImpl: fakeFetch({ ok: true, status: "invalid" }) });
  assert.equal(inv.activated, false);
});

// ---- 会員専用（2026-12-27。フリー版は廃止）----

test("should let only members through assertMember and explain with the shared lock message", () => {
  assert.throws(() => assertMember(/** @type {any} */ ({ mode: "free", message: "" })), (e) => e instanceof EntitlementError && e.message === LOCK_MESSAGE);
  assert.throws(() => assertMember(/** @type {any} */ (null)), EntitlementError);
  assert.doesNotThrow(() => assertMember({ mode: "full", message: "" }));
  assert.equal(JOIN_URL, "https://service.if-juku.net/Ashura");
  assert.ok(LOCK_MESSAGE.startsWith("アシュラ会員専用です。") && LOCK_MESSAGE.endsWith(JOIN_URL));
  assert.equal(FREE_CREDIT, "");
});

test("should answer non-members with the lock message and no leftover free-plan limits", async (t) => {
  const s = setup(t);
  const none = await resolveEntitlement({ ...s, env: {}, fetchImpl: fakeFetch({ ok: true, status: "active" }) });
  assert.equal(none.message, LOCK_MESSAGE);
  assert.equal(/** @type {any} */ (none).limits, undefined);
  const ended = await resolveEntitlement({ ...s, env: { ASHURA_MEMBER_KEY: "k" }, fetchImpl: fakeFetch({ ok: true, status: "invalid", reason: "membership_inactive" }) });
  assert.equal(ended.message, "会員期間が終了しています。 " + LOCK_MESSAGE);
  const unknown = await resolveEntitlement({ ...s, env: { ASHURA_MEMBER_KEY: "k" }, fetchImpl: fakeFetch({ ok: true, status: "invalid" }) });
  assert.equal(unknown.message, "会員の登録が確認できませんでした。 " + LOCK_MESSAGE);
});

test("should not use a cache made for a different member key", async (t) => {
  const s = setup(t);
  await resolveEntitlement({ ...s, env: { ASHURA_MEMBER_KEY: "k1" }, fetchImpl: fakeFetch({ ok: true, status: "active" }) });
  const e = await resolveEntitlement({ ...s, env: { ASHURA_MEMBER_KEY: "k2" }, fetchImpl: failingFetch });
  assert.equal(e.mode, "free");
});

test("should not trust a cache dated in the future", async (t) => {
  const s = setup(t);
  await resolveEntitlement({ ...s, env: { ASHURA_MEMBER_KEY: "k" }, fetchImpl: fakeFetch({ ok: true, status: "active" }), now: () => Date.now() + 5 * 86_400_000 });
  const e = await resolveEntitlement({ ...s, env: { ASHURA_MEMBER_KEY: "k" }, fetchImpl: failingFetch });
  assert.equal(e.mode, "free");
});

// ---- 会員判定の改善（2026-11-11。plans/20261111-license-hardening.md）----

test("should wait up to 15 seconds for the license server", () => {
  const src = fs.readFileSync(new URL("../../core/entitlement.mjs", import.meta.url), "utf8");
  assert.match(src, /const VERIFY_TIMEOUT_MS = 15000;/);
});

test("activateByEmail should also write the license cache so a failing verify right after stays full", async (t) => {
  const s = setup(t);
  const ok = await activateByEmail("a@example.com", { ashuraHome: s.ashuraHome, fetchImpl: fakeFetch({ ok: true, status: "active", key: "K" }) });
  assert.equal(ok.activated, true);
  const e = await resolveEntitlement({ ...s, env: {}, fetchImpl: failingFetch });
  assert.equal(e.mode, "full");
});

test("should mark only answers from the server as definitive", async (t) => {
  const s = setup(t);
  const env = { ASHURA_MEMBER_KEY: "k" };
  /** @type {{ definitive?: boolean }} */ const a = {};
  /** @type {{ definitive?: boolean }} */ const i = {};
  /** @type {{ definitive?: boolean }} */ const d = {};
  await resolveEntitlement({ ...s, env, state: a, fetchImpl: fakeFetch({ ok: true, status: "active" }) });
  await resolveEntitlement({ ...s, env, state: i, fetchImpl: fakeFetch({ ok: true, status: "invalid" }) });
  await resolveEntitlement({ ...s, env, state: d, fetchImpl: failingFetch });
  assert.equal(a.definitive, true);
  assert.equal(i.definitive, true);
  assert.equal(d.definitive, undefined);
});

test("memo should reuse answers, refresh stale ones in the background, follow key changes and not keep failures", async () => {
  let key = "k1";
  let now = 0;
  let calls = 0;
  let answer = "full";
  let definitive = true;
  const memo = createEntitlementMemo({
    readKey: () => key,
    now: () => now,
    resolve: async (state) => {
      calls++;
      if (definitive) state.definitive = true;
      return /** @type {any} */ ({ mode: answer });
    },
  });
  assert.equal((await memo.get()).mode, "full");
  await memo.get();
  assert.equal(calls, 1, "5 分以内はサーバーに聞かない");
  now = 6 * 60_000;
  answer = "free";
  assert.equal((await memo.get()).mode, "full", "古い判定をすぐ返す");
  await new Promise((r) => setImmediate(r));
  assert.equal(calls, 2, "裏で確かめ直す");
  assert.equal((await memo.get()).mode, "free", "確かめ直した結果を使う");
  key = "k2";
  answer = "full";
  assert.equal((await memo.get()).mode, "full", "キーが変わったらすぐ確かめる");
  assert.equal(calls, 3);
  definitive = false;
  memo.forget();
  await memo.get();
  await memo.get();
  assert.equal(calls, 5, "つながらなかった判定は覚えない");
});

test("memo should not use a remembered answer beyond the 30-day cache limit", async () => {
  let now = 0;
  let calls = 0;
  let definitive = true;
  const memo = createEntitlementMemo({
    readKey: () => "k",
    now: () => now,
    resolve: async (state) => {
      calls++;
      if (definitive) state.definitive = true;
      return /** @type {any} */ ({ mode: definitive ? "full" : "free" });
    },
  });
  await memo.get();
  now = 31 * 86_400_000; // 31 日、通信障害が続いた
  definitive = false;
  assert.equal((await memo.get()).mode, "free", "30 日を超えた判定は使わず、確かめた結果を待つ");
  assert.equal(calls, 2);
});

test("memo should take a newer cached answer while the server is down", async () => {
  let now = 0;
  let answer = "free";
  let definitive = true;
  const memo = createEntitlementMemo({
    readKey: () => "k",
    now: () => now,
    resolve: async (state) => {
      if (definitive) state.definitive = true;
      return /** @type {any} */ ({ mode: answer });
    },
  });
  await memo.get();
  // 別の奥義で同じキーを認証し直してキャッシュができた。認証サーバーは落ちている
  answer = "full";
  definitive = false;
  now = 6 * 60_000;
  await memo.get();
  await new Promise((r) => setImmediate(r));
  assert.equal((await memo.get()).mode, "full");
});

