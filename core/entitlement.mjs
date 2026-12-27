// @ts-check
// アシュラ会員判定（UI・API・CLI 共通）。
// 移植元 InstagramPost の lib/ashura/license.ts の判定（会員キーの読み込み順・30 日キャッシュ・
// 障害時はキャッシュでフル・メールでの認証）を JS に移したもの。計画: 方針 14・Task 11・12
//
// 2026-12-27: フリー版は廃止。会員（30 日無料中を含む）だけが作れる。
// 会員でないとき（mode: "free"）は、作る・変える操作をすべて断り、これまでに作ったものを
// 見る・保存する・消すことと、会員認証だけを通す（全奥義共通の決まり）。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

export const TOOL_NAME = "ThreadsPost";
export const CACHE_FILE = "threadspost-license-cache.json";
const DEFAULT_LICENSE_URL =
  "https://script.google.com/macros/s/AKfycbw3cuKZaSqCgqFTK3C-uVjCKaea3MKNQD_1zl0nZiaJ2AMV6xQzmmKrXNHZjaoIeXsE/exec";
// GAS の転送だけで 3〜5 秒かかることがあるため 15 秒待つ（2026-11-11）
const VERIFY_TIMEOUT_MS = 15000;
const CACHE_TTL_DAYS = 30;
export const JOIN_URL = "https://service.if-juku.net/Ashura";
// 会員でないときに出す文（全奥義共通）
export const LOCK_MESSAGE =
  "アシュラ会員専用です。これまでに作ったものは、そのまま手元に残っています。続きを作るには会員に戻ってください。 " + JOIN_URL;
export const FREE_MESSAGE = LOCK_MESSAGE;
// 以前のフリー版のクレジット（廃止。古い呼び出しのために空で残す）
export const FREE_CREDIT = "";

/**
 * @typedef {{ mode: "full"|"free", message: string, premiumPrompt?: string }} Entitlement
 * @typedef {(url: string, init?: any) => Promise<{ ok: boolean, json(): Promise<any> }>} FetchLike
 */

/** @param {string} mode @param {string} message @param {string} [premiumPrompt] @returns {Entitlement} */
function make(mode, message, premiumPrompt) {
  return mode === "full" ? { mode: "full", message, premiumPrompt } : { mode: "free", message };
}

/** @param {{ ashuraHome?: string, env?: NodeJS.ProcessEnv }} o */
function homeOf(o) {
  const env = o.env ?? process.env;
  return o.ashuraHome || env.ASHURA_HOME || path.join(os.homedir(), ".ashura");
}

/**
 * 会員キーを読む（優先順: 環境変数 → 作業フォルダの ashura-key.txt → ~/.ashura/member.json）。
 * @param {{ ashuraHome?: string, env?: NodeJS.ProcessEnv, cwd?: string }} o
 */
export function readMemberKey(o = {}) {
  const env = o.env ?? process.env;
  const k = (env.ASHURA_MEMBER_KEY || "").trim();
  if (k) return k;
  const candidates = [path.join(o.cwd ?? process.cwd(), "ashura-key.txt"), path.join(homeOf(o), "member.json")];
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const raw = fs.readFileSync(p, "utf8");
      const key = p.endsWith(".json") ? String(JSON.parse(raw).key || "").trim() : raw.trim().split(/\s+/)[0] || "";
      if (key) return key;
    } catch {
      /* 読めないものは飛ばす */
    }
  }
  return "";
}

/** @param {string} url @param {FetchLike} fetchImpl */
async function getJson(url, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { signal: controller.signal, redirect: "follow" });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 会員判定。サーバーが明確に invalid と答えたときだけ会員でない扱いにする（フェイルオープン）。
 * state を渡すと、サーバーが明確に答えた（会員・会員でない）ときだけ state.definitive = true にする（覚えてよい判定の印）。
 * @param {{ fetchImpl?: FetchLike, ashuraHome?: string, env?: NodeJS.ProcessEnv, cwd?: string, now?: () => number, state?: { definitive?: boolean } }} [o]
 * @returns {Promise<Entitlement>}
 */
export async function resolveEntitlement(o = {}) {
  const env = o.env ?? process.env;
  const fetchImpl = o.fetchImpl ?? /** @type {FetchLike} */ (/** @type {unknown} */ (fetch));
  const now = o.now ?? Date.now;
  const home = homeOf(o);
  const cachePath = path.join(home, CACHE_FILE);
  const key = readMemberKey(o);
  if (!key) return make("free", LOCK_MESSAGE);
  // キャッシュは、認証したキーに結び付ける（キーを変えたら使わない）
  const keyHash = crypto.createHash("sha256").update(key).digest("hex");
  const url = env.ASHURA_LICENSE_URL || DEFAULT_LICENSE_URL;
  try {
    const data = await getJson(`${url}?action=verify&key=${encodeURIComponent(key)}`, fetchImpl);
    if (data?.ok && data.status === "active") {
      const premiumPrompt = data.payload?.premiumPrompt || "";
      try {
        fs.mkdirSync(home, { recursive: true });
        fs.writeFileSync(cachePath, JSON.stringify({ verifiedAt: now(), keyHash, premiumPrompt }));
      } catch {
        /* キャッシュが書けなくても判定は使う */
      }
      if (o.state) o.state.definitive = true;
      return make("full", "アシュラ会員として認証しました（フル版）", premiumPrompt);
    }
    if (data?.ok && data.status === "invalid") {
      try {
        fs.rmSync(cachePath, { force: true });
      } catch {
        /* noop */
      }
      const why = data.reason === "membership_inactive" ? "会員期間が終了しています。" : "会員の登録が確認できませんでした。";
      if (o.state) o.state.definitive = true;
      return make("free", `${why} ${LOCK_MESSAGE}`);
    }
    throw new Error("unexpected response");
  } catch {
    try {
      const c = JSON.parse(fs.readFileSync(cachePath, "utf8"));
      const age = now() - Number(c.verifiedAt);
      if (c.keyHash === keyHash && Number.isFinite(age) && age >= 0 && age <= CACHE_TTL_DAYS * 86_400_000) {
        return make("full", "認証サーバーに接続できないため、前回の認証結果でフル版として動いています", c.premiumPrompt || "");
      }
    } catch {
      /* キャッシュなし */
    }
    return make("free", "認証サーバに接続できませんでした。会員の方は、つながる場所でもう一度お試しください。 " + LOCK_MESSAGE);
  }
}

/**
 * メールアドレスで会員認証し、成功したら ~/.ashura/member.json に会員キーを保存する（全奥義共通）。
 * @param {string} email
 * @param {{ fetchImpl?: FetchLike, ashuraHome?: string, env?: NodeJS.ProcessEnv }} [o]
 * @returns {Promise<{ activated: boolean, message: string }>}
 */
export async function activateByEmail(email, o = {}) {
  const env = o.env ?? process.env;
  const fetchImpl = o.fetchImpl ?? /** @type {FetchLike} */ (/** @type {unknown} */ (fetch));
  const trimmed = String(email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return { activated: false, message: "メールアドレスの形式が正しくありません。" };
  const url = env.ASHURA_LICENSE_URL || DEFAULT_LICENSE_URL;
  try {
    const data = await getJson(`${url}?action=activate&email=${encodeURIComponent(trimmed)}`, fetchImpl);
    if (data?.ok && data.status === "active" && data.key) {
      const home = homeOf(o);
      fs.mkdirSync(home, { recursive: true });
      fs.writeFileSync(path.join(home, "member.json"), JSON.stringify({ key: data.key, email: trimmed }), { mode: 0o600 });
      // サーバーが「会員」と答えたので、認証キャッシュも書く（直後の確認が遅れても会員でない扱いにしない）
      const cachePath = path.join(home, CACHE_FILE);
      let premiumPrompt = "";
      try {
        premiumPrompt = String(JSON.parse(fs.readFileSync(cachePath, "utf8")).premiumPrompt || "");
      } catch {
        /* 前のキャッシュなし */
      }
      try {
        const keyHash = crypto.createHash("sha256").update(String(data.key)).digest("hex");
        fs.writeFileSync(cachePath, JSON.stringify({ verifiedAt: Date.now(), keyHash, premiumPrompt }));
      } catch {
        /* キャッシュが書けなくても認証は成功 */
      }
      return { activated: true, message: "会員認証が完了しました。すべての奥義がフル機能で使えます。" };
    }
    if (data?.ok && data.status === "invalid") {
      const why =
        data.reason === "membership_inactive"
          ? "会員契約が確認できませんでした（会費のお支払い状況をご確認ください）。"
          : "このメールアドレスは会員登録が見つかりませんでした。";
      return { activated: false, message: `${why} 入会・再入会: ${JOIN_URL}` };
    }
    throw new Error("server error");
  } catch {
    return { activated: false, message: "認証サーバーに接続できませんでした。時間をおいて再度お試しください。" };
  }
}

/**
 * 判定を覚える（2026-11-11。plans/20261111-license-hardening.md）。
 * サーバーが明確に答えた判定（会員・会員でない）だけを、会員キーごとに ttlMs（既定 5 分）覚える。
 * 古くなったら前の判定をすぐ返しつつ裏で確かめ直す（画面を待たせない）。
 * つながらなかった判定は覚えない。キーが変わったら使わない。メール認証のあとは forget() で忘れる。
 * 覚えた判定を使ってよいのは、最後にサーバーが答えてから maxMs（既定 30 日。つながらないときのキャッシュの決まりと同じ）まで。
 * @param {{ resolve: (state: { definitive?: boolean }) => Promise<Entitlement>, readKey: () => string, ttlMs?: number, maxMs?: number, now?: () => number }} o
 */
export function createEntitlementMemo(o) {
  const ttl = o.ttlMs ?? 5 * 60_000;
  const maxAge = o.maxMs ?? CACHE_TTL_DAYS * 86_400_000;
  const now = o.now ?? Date.now;
  /** @type {{ key: string, at: number, value: Entitlement } | null} */
  let memo = null;
  /** @type {{ key: string, promise: Promise<Entitlement> } | null} */
  let inflight = null;
  let gen = 0;
  /** @param {string} key */
  function refresh(key) {
    if (inflight && inflight.key === key) return inflight.promise;
    const g = gen;
    /** @type {{ definitive?: boolean }} */
    const state = {};
    const promise = o
      .resolve(state)
      .then((value) => {
        if (g !== gen) return value;
        if (state.definitive) memo = { key, at: now(), value };
        // つながらなかったときの判定（キャッシュでフル版など）は、覚えた時刻は変えずに中身だけ新しくする
        else if (memo && memo.key === key) memo = { key, at: memo.at, value };
        return value;
      })
      .finally(() => {
        if (inflight && inflight.promise === promise) inflight = null;
      });
    inflight = { key, promise };
    return promise;
  }
  return {
    /** @returns {Promise<Entitlement>} */
    async get() {
      const key = o.readKey();
      if (memo && memo.key === key && now() - memo.at < maxAge) {
        if (now() - memo.at < ttl) return memo.value;
        refresh(key).catch(() => {});
        return memo.value;
      }
      return refresh(key);
    },
    forget() {
      memo = null;
      inflight = null;
      gen++;
    },
  };
}

export class EntitlementError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = "EntitlementError";
  }
}

/**
 * 会員だけができる操作（作る・生成する・変える・書き出す）の入口で呼ぶ。会員でなければ EntitlementError（LOCK_MESSAGE）。
 * @param {Entitlement} e
 */
export function assertMember(e) {
  if (!e || e.mode !== "full") throw new EntitlementError(LOCK_MESSAGE);
}
