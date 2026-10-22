import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadDocs,
  characterRefs,
  buildOutlinePrompt,
  buildImagePrompt,
  buildAutoDraftPrompt,
  OUTLINE_SCHEMA,
  isBrandBlank,
  blankBrandNote,
  BRAND_PLACEHOLDER,
} from "../../core/prompts.mjs";
import { makeTempRoot } from "../helpers/temp-root.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "../..");

test("should load brand.md and threads-format.md from the app root", () => {
  const docs = loadDocs({ appRoot });
  assert.match(docs, /発信者とブランド/);
  assert.match(docs, /Threads 投稿の作法/);
});

/** 一時フォルダに brand.md と _brand/*.png を置いたアプリのルートを作る @param {string} brand @param {string[]} pngs */
function tempApp(brand, pngs) {
  const t = makeTempRoot();
  fs.mkdirSync(path.join(t.root, "public", "docs"), { recursive: true });
  fs.mkdirSync(path.join(t.root, "public", "_brand"), { recursive: true });
  fs.writeFileSync(path.join(t.root, "public", "docs", "brand.md"), brand);
  for (const f of pngs) fs.writeFileSync(path.join(t.root, "public", "_brand", f), "");
  return t;
}

test("should pick one reference image per character named in brand.md", (t) => {
  const app = tempApp("## キャラクター\n\n- ハナ（hana）: 受付の女性\n- タロウ（taro）: 店長\n", ["hana_happy.png", "hana_normal.png", "taro_think.png", "other_normal.png"]);
  t.after(() => app.cleanup());
  const refs = characterRefs({ appRoot: app.root });
  assert.ok(refs.every((p) => path.isAbsolute(p) && p.endsWith(".png")));
  assert.deepEqual(refs.map((p) => path.basename(p)).sort(), ["hana_normal.png", "taro_think.png"]);
});

test("should not use any bundled character when the distributed brand.md names none", () => {
  assert.deepEqual(characterRefs({ appRoot }), []);
});

test("distributed brand.md should be a neutral template without invitations to a specific service", () => {
  const brand = fs.readFileSync(path.join(appRoot, "public/docs/brand.md"), "utf8");
  for (const s of ["Ashura", "アシュラ", "if(塾)", "無料トライアル", "モブ太", "mobuta"]) assert.ok(!brand.includes(s), `found ${s}`);
  assert.ok(brand.includes(BRAND_PLACEHOLDER));
  assert.equal(isBrandBlank({ appRoot }), true);
});

test("should treat brand.md as filled once the sender line is rewritten", (t) => {
  const filled = tempApp("## 発信者\n\n- 発信者（だれが発信するか）: 町のパン屋\n- 想定読者: （ここに書く）\n\n## 使わない表現\n", []);
  const blank = tempApp("## 発信者\n\n- 発信者（だれが発信するか）: （ここに書く）\n", []);
  const missing = makeTempRoot();
  t.after(() => [filled, blank, missing].forEach((x) => x.cleanup()));
  assert.equal(isBrandBlank({ appRoot: filled.root }), false);
  assert.equal(isBrandBlank({ appRoot: blank.root }), true);
  assert.equal(isBrandBlank({ appRoot: missing.root }), true);
});

test("should tell the model how to handle blank template items only when they remain", () => {
  const brief = { theme: "t", kind: "text" };
  const base = { brief, history: [], currentDraft: null, userMessage: null, limits: { kinds: ["text"] } };
  const blank = buildOutlinePrompt({ ...base, docs: `- 発信者: ${BRAND_PLACEHOLDER}` });
  assert.match(blank, /未記入/);
  assert.match(blank, /推測で埋めない/);
  assert.match(buildAutoDraftPrompt({ theme: "t", kind: "text", docs: `- 発信者: ${BRAND_PLACEHOLDER}`, characterRefs: [], recentOpenings: [] }), /未記入/);
  assert.equal(blankBrandNote("- 発信者: 町のパン屋"), "");
  assert.doesNotMatch(buildOutlinePrompt({ ...base, docs: "- 発信者: 町のパン屋" }), /未記入の項目の扱い/);
});

test("should require a PR label in the post body and forbid made-up experiences in every text prompt", () => {
  const brief = { theme: "t", kind: "text" };
  const prompts = [
    buildOutlinePrompt({ brief, docs: "", history: [], currentDraft: null, userMessage: null, limits: { kinds: ["text"] }, premiumPrompt: "PREMIUM" }),
    buildAutoDraftPrompt({ theme: "t", kind: "text", docs: "", characterRefs: [], recentOpenings: [], premiumPrompt: "PREMIUM" }),
  ];
  for (const p of prompts) {
    assert.match(p, /本文（draft\.text）の先頭か末尾に「PR」などの表示を入れる/);
    assert.match(p, /自分への返信（draft\.selfReplyText）.*にだけ書くのでは足りない/);
    assert.match(p, /令和5年内閣府告示第19号/);
    assert.match(p, /Branded Content Policies/);
    assert.match(p, /体験談として書かない/);
    // 法令・規約の決まりは、追加の方針（premiumPrompt）より前に置き、優先すると書く
    assert.ok(p.indexOf("体験談として書かない") < p.indexOf("PREMIUM"));
    assert.match(p, /追加の方針より優先する/);
  }
});

test("distributed themes should not be made-up experience stories", () => {
  const themes = fs
    .readFileSync(path.join(appRoot, "ops/themes.txt"), "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  assert.ok(themes.length > 0);
  for (const th of themes) assert.doesNotMatch(th, /話$|てみた$|浮いた|消えた|半分|一瞬/, th);
});

test("should include the docs in every prompt", () => {
  const docs = "DOCS-MARKER";
  const brief = { theme: "議事録", audience: "社会人", tone: "やさしく", kind: "carousel", slideCount: 3 };
  const draft = { kind: "carousel", text: "本文", images: [{ slot: 1, revision: null, headline: "h", body: "b", prompt: "p" }, { slot: 2, revision: null }] };
  assert.match(buildOutlinePrompt({ brief, docs, history: [], currentDraft: null, userMessage: null, limits: { kinds: ["text", "image", "carousel"] } }), /DOCS-MARKER/);
  assert.match(buildImagePrompt({ draft: /** @type {any} */ (draft), slots: [1], docs, characterRefs: [] }), /DOCS-MARKER/);
  assert.match(buildAutoDraftPrompt({ theme: "t", kind: "text", docs, characterRefs: [], recentOpenings: [] }), /DOCS-MARKER/);
});

test("should not hard-code brand names in the prompt builder", () => {
  const src = fs.readFileSync(path.join(appRoot, "core/prompts.mjs"), "utf8");
  for (const s of ["if(塾)", "Ashura", "アシュラ", "モブ太"]) assert.ok(!src.includes(s), `found ${s}`);
});

test("should ask only for requested slots and tell where to save", () => {
  const draft = { kind: "carousel", text: "本文", images: [{ slot: 1, revision: 1, headline: "一" }, { slot: 2, revision: null, headline: "二" }] };
  const p = buildImagePrompt({ draft: /** @type {any} */ (draft), slots: [2], docs: "", characterRefs: ["/a/ashura.png"] });
  assert.match(p, /images\/slide-02\.png/);
  assert.ok(!p.includes("images/slide-01.png"));
  assert.match(p, /\/a\/ashura\.png/);
  assert.match(p, /TMPDIR/);
});

test("should restrict kinds in the outline prompt for free users", () => {
  const p = buildOutlinePrompt({ brief: { theme: "t", kind: "carousel" }, docs: "", history: [], currentDraft: null, userMessage: null, limits: { kinds: ["text"] } });
  assert.match(p, /"text" だけ/);
});

test("outline schema should require reply and draft with strict objects", () => {
  assert.deepEqual(OUTLINE_SCHEMA.required, ["reply", "draft"]);
  assert.equal(OUTLINE_SCHEMA.additionalProperties, false);
  const d = OUTLINE_SCHEMA.properties.draft;
  assert.equal(d.additionalProperties, false);
  assert.deepEqual([...d.required].sort(), Object.keys(d.properties).sort());
});

test("should list the user's photos with their ids in the outline prompt", () => {
  const p = buildOutlinePrompt({ brief: { theme: "t", photoMode: true }, docs: "", history: [], currentDraft: null, userMessage: null, limits: { kinds: ["text", "image", "carousel"] }, photos: [{ photoId: "p000000000001" }, { photoId: "p000000000002" }] });
  assert.match(p, /p000000000001/);
  assert.match(p, /加工しない|描き直さない/);
});
