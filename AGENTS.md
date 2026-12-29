## 使い方の案内 — 最初の返答で一言だけ添える

ユーザーの最初のメッセージへの返答に、次の案内を短く添える（毎回は不要・これ以上足さない）。「モード」という言葉は使わず、2 つから選ばせない:
「作りたいものを、そのまま言ってください（例: 『〇〇の Threads 投稿の下書きを作って』）。『起動して』と言えば、画面を見ながら作れます。」
ユーザーがもうやりたいことを言っているなら、この案内は出さずにすぐ始め、できあがりの報告の最後に「『起動して』と言えば、画面を見ながら直せます」とだけ添える。

- **UI モード**: 「起動して」「画面を開いて」と言われたら、手順を組み立てずに `bash ashura-start.sh` を実行し、最後の `ASHURA_URL=...` を「起動しました: URL」と 1 行で報告する。失敗したときだけ、出力と `.ashura/server.log` を読んで直し、もう一度実行する。停止は `bash ashura-start.sh stop`。
- **AI モード**: 下書きを作るときは `node scripts/auto-post.mjs --theme="…" --kind=text` を使う（アシュラ会員のみ。会員でなければ「アシュラ会員専用です」と出て終了コード 1 で終わるので、その案内をそのまま伝え、別の方法で作らない）。できた下書きは画面の「下書きの一覧」で確かめてもらう。

## 会員専用（2026-12-27）

- アシュラ会員専用（30 日無料の期間中も会員）。会員でないときは、作る操作（下書きを作る・直す・複製する・画像を作る・写真を取り込む・文字を入れ直す・投稿パッケージを保存する・無人実行）は断られ、画面の上に「会員専用です」の案内が出る。そこに会員のメールアドレスを入れると使えるようになる
- これまでに作った下書き・画像・投稿パッケージは、会員でなくなっても見る・保存する（ZIP）・フォルダを開く・消すことができる
- 判定は `core/entitlement.mjs`（`assertMember`）。画面の API は `server/handlers.mjs` の `requireMember`、生成・書き出しの本体（`core/generation.mjs`・`core/export.mjs`・`core/auto.mjs`）でも同じ判定をする。フリー版の制限（テキストのみ・クレジット付与など）は廃止した

## 守ること

- **Threads への投稿は、人間の承認なしに行わない。** 今の段階（第一段階の前半）は下書きまで。`--publish` は未対応（終了コード 2）。コードは 2026-10-07 にアシュラ奥義「Threads Post」として Getabako/ThreadsPost で配布を始めた
- AI が Threads API を直接呼ばない。投稿は、第一段階の後半で作る `core/runner.mjs` だけが行う
- Codex のモデルは、`core/model.mjs` が codex のモデルの一覧（`codex debug models`）から**毎回いちばん新しいもの**を選ぶ（人間の指示 2026-10-22「全ての秘奥義を統一」）。一覧が読めないときだけ `gpt-6.1-sol`・推論 medium。固定したいときは `THREADSPOST_MODEL`（推論は `THREADSPOST_EFFORT`）
- 有料の API キー（OpenAI API など）で文章・画像を作らない。画像は Codex 内蔵の image_gen だけ
- 投稿の作法・ブランドは `public/docs/*.md` だけに書く。コード（`core/prompts.mjs`）に直書きしない。例外は法令・規約の決まり（体験談を作らない・広告に「PR」を入れる）で、`brand.md` を書き換えても外れないよう `core/prompts.mjs` の `HONESTY_RULES` に固定で持つ
- 配布する `public/docs/brand.md` は、使う人が自分の発信のために書き換える中立の雛形にしておく。特定のサービスへ誘う文を入れない
- 計画書 `../plans/20261002-threads-post-phase1.md` と違うことをするときは、止めて人間に相談する

## 開発の作法

- 中核は `core/*.mjs`（素の ESM + JSDoc + `// @ts-check`）。Next.js の API（`app/api/**/route.ts`）は `server/handlers.mjs` を呼ぶだけ
- テストは `npm test`（node:test）。偽の Codex（`test/fixtures/fake-codex.mjs`）で動き、本物は呼ばない
- 変更の後は `npm test`・`npm run type-check`・`npm run lint`・`npm run build` を通す

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
