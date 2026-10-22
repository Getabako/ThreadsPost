// @ts-check
// いつも最新のモデルを使う（人間の指示 2026-10-13「毎回最新のモデルになっていて欲しい」）。
// codex の「モデルの一覧」（`codex debug models`。codex の更新と OpenAI 側の一覧に合わせて変わる）を読み、
// 一覧に出ている（visibility=list）・画像を読める・おすすめの順番（priority）がいちばん上のモデルを選ぶ。
// そのモデルに後継（upgrade）が指定されていれば後継を使う。一覧が読めないときだけ FALLBACK_MODEL を使う。
// 固定したいときは環境変数 THREADSPOST_MODEL で指定できる。

import { spawn } from "node:child_process";
import { buildCodexEnv } from "./codex.mjs";

/** 一覧が読めないときに使うモデル（2026-10-13 時点の一覧の先頭） */
export const FALLBACK_MODEL = "gpt-6.1-sol";
const FALLBACK_EFFORT = "medium";
const CACHE_MS = 60 * 60_000;
/** 一覧に出ていても、下書きづくりには使わない用途専用のモデル */
const EXCLUDE = new Set(["codex-auto-review"]);

/** @typedef {{ model: string, effort: string, source: "catalog" | "fallback" | "override" }} ModelChoice */

/**
 * 一覧からモデルを選ぶ。
 * @param {any} catalog @param {{ needImage: boolean }} o
 * @returns {ModelChoice}
 */
export function pickModel(catalog, o) {
  const models = /** @type {any[]} */ (Array.isArray(catalog?.models) ? catalog.models : []);
  const bySlug = new Map(models.map((m) => [m.slug, m]));
  const usable = models
    .filter((m) => typeof m?.slug === "string" && m.visibility === "list" && !EXCLUDE.has(m.slug))
    .filter((m) => !o.needImage || (Array.isArray(m.input_modalities) && m.input_modalities.includes("image")))
    .sort((a, b) => Number(a.priority ?? 999) - Number(b.priority ?? 999));
  let m = usable[0];
  if (!m) throw new Error("使えるモデルが一覧にありません");
  // 後継が指定されていれば、たどる（行き来しないよう回数を限る）
  for (let i = 0; i < 5 && m.upgrade?.model && bySlug.has(m.upgrade.model); i++) m = bySlug.get(m.upgrade.model);
  if (m.upgrade?.model && !bySlug.has(m.upgrade.model)) m = { ...m, slug: m.upgrade.model };
  const levels = (Array.isArray(m.supported_reasoning_levels) ? m.supported_reasoning_levels : []).map((/** @type {any} */ l) => l.effort);
  const effort = levels.includes("medium") || !levels.length ? "medium" : m.default_reasoning_level ?? levels[0];
  return { model: m.slug, effort, source: "catalog" };
}

/** `codex debug models` を読む（20 秒で打ち切る） @returns {Promise<any>} */
export function readCodexCatalog() {
  return new Promise((resolve, reject) => {
    let out = "";
    const p = spawn("codex", ["debug", "models"], { env: /** @type {NodeJS.ProcessEnv} */ (buildCodexEnv(process.env)), stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    const t = setTimeout(() => {
      p.kill("SIGKILL");
      reject(new Error("モデルの一覧の取得が時間切れになりました"));
    }, 20_000);
    p.stdout.on("data", (b) => (out += b));
    p.on("error", (e) => (clearTimeout(t), reject(e)));
    p.on("close", (code) => {
      clearTimeout(t);
      if (code !== 0) return reject(new Error(`codex debug models が終了コード ${code} で終わりました`));
      try {
        resolve(JSON.parse(out));
      } catch {
        reject(new Error("モデルの一覧を読み取れませんでした"));
      }
    });
  });
}

/** @type {Map<string, { at: number, value: ModelChoice }>} */
const cache = new Map();

/** テスト用 */
export function clearModelCache() {
  cache.clear();
}

/**
 * 今使うモデルを決める（1時間はキャッシュする）。
 * @param {{ needImage?: boolean, env?: NodeJS.ProcessEnv, readCatalog?: () => Promise<any>, now?: () => number }} [o]
 * @returns {Promise<ModelChoice>}
 */
export async function resolveModel(o = {}) {
  const env = o.env ?? process.env;
  if (env.THREADSPOST_MODEL) return { model: env.THREADSPOST_MODEL, effort: env.THREADSPOST_EFFORT || FALLBACK_EFFORT, source: "override" };
  // node --test の中では本物の codex を呼ばない（o.readCatalog を渡したテストは除く）
  if (env.NODE_TEST_CONTEXT && !o.readCatalog) return { model: FALLBACK_MODEL, effort: FALLBACK_EFFORT, source: "fallback" };
  const now = o.now ?? Date.now;
  const key = o.needImage === false ? "text" : "image";
  const hit = cache.get(key);
  if (hit && now() - hit.at < CACHE_MS) return hit.value;
  let value;
  try {
    value = pickModel(await (o.readCatalog ?? readCodexCatalog)(), { needImage: o.needImage !== false });
  } catch {
    value = /** @type {ModelChoice} */ ({ model: FALLBACK_MODEL, effort: FALLBACK_EFFORT, source: "fallback" });
  }
  cache.set(key, { at: now(), value });
  return value;
}
