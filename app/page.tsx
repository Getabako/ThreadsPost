"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  ApiError,
  countChars,
  mediaUrl,
  photoUrl,
  uploadPhoto,
  type Brief,
  type Draft,
  type DraftImage,
  type JobSummary,
  type JobView,
  type Kind,
  type Layout,
  type Tone,
  type Focus,
  type Status,
} from "@/lib/client";
import {
  AshuraThinking,
  Card,
  CharacterDialog,
  Field,
  Icon,
  Notice,
  SectionTitle,
  SiteHeader,
  Stepper,
  inputCls,
  primaryBtn,
  secondaryBtn,
} from "./components/ui";

const STEPS = ["テーマ", "下書き", "画像", "仕上げ"];
const REPLY_CONTROLS: Array<[string, string]> = [
  ["everyone", "だれでも"],
  ["accounts_you_follow", "自分がフォローしている人"],
  ["followers_only", "フォロワーだけ"],
  ["mentioned_only", "メンションした人だけ"],
  ["parent_post_author_only", "自分だけ"],
];
const KIND_LABEL: Record<Kind, string> = { text: "テキスト", image: "画像 1 枚", carousel: "カルーセル" };
const LAYOUT_OPTIONS: Array<[Layout, string]> = [
  ["bottom", "下に帯"],
  ["top", "上に帯"],
  ["center", "真ん中に枠"],
  ["none", "文字なし"],
];
const TONE_OPTIONS: Array<[Tone, string]> = [
  ["dark", "黒地に白い文字"],
  ["light", "白地に黒い文字"],
];
const FOCUS_OPTIONS: Array<[Focus, string]> = [
  ["center", "真ん中を残す"],
  ["top", "上を残す"],
  ["bottom", "下を残す"],
];
const selectCls = "rounded-xl border border-stone-300 px-3 py-2.5 text-base bg-white shadow-[0_3px_0_#d6d3d1] disabled:opacity-50 disabled:shadow-none";

/** うまくいかなかったときの案内（英語のエラー文や記録の行は画面に出さない） */
function failureText(g: { purpose: string; status: string; detail: string | null }): string {
  const what = g.purpose === "images" ? "画像づくり" : "下書きづくり";
  const d = (g.detail ?? "").toLowerCase();
  if (g.status === "interrupted") return `${what}を途中で止めました。続けるときは、もう一度作ってください。`;
  if (g.status === "timeout") return `${what}に時間がかかりすぎたので止めました。もう一度試してください。`;
  if (/login|logged|auth|401|unauthorized/.test(d)) return `${what}ができませんでした。Codex にログインできていないようです。Codex を開いてログインしてから、もう一度試してください。`;
  if (/limit|quota|429|rate/.test(d)) return `${what}ができませんでした。Codex の使える量がいっぱいのようです。時間をおいて、もう一度試してください。`;
  return `${what}がうまくいきませんでした。もう一度試してください。何度も同じなら、Codex に「Threads Post がうまく動かない」と伝えてください。`;
}

/** 保存先の表示。パソコンの中の長い場所（利用者の名前が入る）は出さず、フォルダの名前だけにする */
function folderLabel(dir: string): string {
  const parts = dir.split(/[\\/]/).filter(Boolean);
  return parts.at(-2) ?? "";
}

type LogLine = { id: number; kind: string; message: string; at: string };

/** 開いたときに出す段: 下書きが無ければ構成、画像が残っていれば画像、それ以外は仕上げ */
function stepFor(v: JobView): number {
  const d = v.job.draft;
  if (!d) return 1;
  if (d.kind !== "text" && (d.images ?? []).some((i) => i.revision === null)) return 2;
  return 3;
}

function readJobFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("job");
}
function writeJobToUrl(jobId: string | null) {
  const u = new URL(window.location.href);
  if (jobId) u.searchParams.set("job", jobId);
  else u.searchParams.delete("job");
  window.history.replaceState(null, "", u.toString());
}

export default function Home() {
  const [status, setStatus] = useState<Status | null>(null);
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [view, setView] = useState<JobView | null>(null);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await api<Status>("GET", "/api/status"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  const loadJobs = useCallback(async () => {
    try {
      setJobs((await api<{ jobs: JobSummary[] }>("GET", "/api/jobs")).jobs);
    } catch {
      /* 一覧が読めなくても続ける */
    }
  }, []);
  const loadView = useCallback(async (id: string) => {
    try {
      const v = await api<JobView>("GET", `/api/jobs/${id}`);
      setView(v);
      return v;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, []);

  useEffect(() => {
    api<Status>("GET", "/api/status")
      .then(setStatus)
      .catch((e: Error) => setError(e.message));
    api<{ jobs: JobSummary[] }>("GET", "/api/jobs")
      .then((r) => setJobs(r.jobs))
      .catch(() => {});
    const id = readJobFromUrl();
    if (id) {
      api<JobView>("GET", `/api/jobs/${id}`)
        .then((v) => {
          setJobId(id);
          setView(v);
          setStep(stepFor(v));
        })
        .catch((e: Error) => setError(e.message));
    }
  }, []);

  // 進み具合（SSE）。生成が終わったら読み直す
  const running = view?.running ?? false;
  const lastEventId = view?.lastEventId ?? 0;
  const lastEventRef = useRef(lastEventId);
  useEffect(() => {
    lastEventRef.current = Math.max(lastEventRef.current, lastEventId);
  }, [lastEventId]);
  useEffect(() => {
    if (!jobId || !running) return;
    const es = new EventSource(`/api/jobs/${jobId}/events?after=${lastEventRef.current}`);
    es.addEventListener("job", (ev) => {
      const r = JSON.parse((ev as MessageEvent).data) as LogLine;
      lastEventRef.current = Math.max(lastEventRef.current, r.id);
      setLogs((p) => [...p.slice(-200), r]);
    });
    es.addEventListener("state", (ev) => {
      const s = JSON.parse((ev as MessageEvent).data) as { running: boolean };
      if (!s.running) {
        es.close();
        loadView(jobId);
        loadJobs();
      }
    });
    es.onerror = () => {
      es.close();
      setTimeout(() => loadView(jobId), 1500);
    };
    return () => es.close();
  }, [jobId, running, loadView, loadJobs]);

  const openJob = async (id: string) => {
    setError(null);
    setLogs([]);
    setJobId(id);
    writeJobToUrl(id);
    const v = await loadView(id);
    if (v) setStep(stepFor(v));
  };
  const newJob = () => {
    setJobId(null);
    setView(null);
    setLogs([]);
    setError(null);
    setStep(0);
    writeJobToUrl(null);
  };

  const draft = view?.job.draft ?? null;
  const maxReachable = !view ? 0 : !draft ? 1 : 3;

  return (
    <>
      <SiteHeader />
      <main className="min-h-screen">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
          <SectionTitle title="Threads Post" subtitle="テーマを書くと、Threads の投稿の下書きができます。" />
          {status && <StatusBanners status={status} onActivated={loadStatus} />}
          {error && (
            <Notice kind="error">
              <div className="flex items-start justify-between gap-3">
                <span>{error}</span>
                <button className="shrink-0 underline font-semibold whitespace-nowrap" onClick={() => setError(null)}>
                  閉じる
                </button>
              </div>
            </Notice>
          )}
          <Stepper
            step={step}
            labels={draft?.kind === "text" ? ["テーマ", "下書き", "画像なし", "仕上げ"] : STEPS}
            maxReachable={maxReachable}
            onJump={(i) => setStep(i === 2 && draft?.kind === "text" ? 3 : i)}
          />

          {step === 0 && (
            <>
              <CharacterDialog ashura="まずは投稿のテーマを教えてくれぬか。" mobuta="Threads は文章が中心なんだよね。まずはテキストで作ってみる！" />
              <Card step="1" title="テーマを書く">
                <BriefForm
                  onCreated={async (id) => {
                    await openJob(id);
                    setStep(1);
                    try {
                      await api("POST", `/api/jobs/${id}/outline`, { message: null });
                      await loadView(id);
                    } catch (e) {
                      setError((e as Error).message);
                    }
                    loadJobs();
                  }}
                  onError={setError}
                />
              </Card>
            </>
          )}

          {step >= 1 && view && (
            <>
              {view.running && <Progress logs={logs} purpose={view.generation?.purpose} onCancel={() => api("POST", `/api/jobs/${view.job.jobId}/cancel`).catch(() => {})} />}
              {!view.running && view.generation && view.generation.status !== "completed" && (
                <Notice kind="warn">{failureText(view.generation)}</Notice>
              )}
              {view.job.state === "frozen" && <Notice kind="info">この下書きは投稿を始めたので直せません。「複製して直す」を使ってください。</Notice>}
            </>
          )}

          {step === 1 && view && (draft || !view.running) && (
            <>
              <CharacterDialog
                ashura="直してほしいところは、言葉で伝えるのじゃ。本文を自分で直してもよい。"
                mobuta="冒頭の 1 行と、最後の問いかけが大事なんだよね。"
                ashuraSrc="/characters/ashura_suggest.png"
                mobutaSrc="/characters/mobuta_think.png"
              />
              <OutlineStep view={view} onChanged={() => loadView(view.job.jobId).then(() => loadJobs())} onError={setError} />
              {draft && (
                <div className="flex justify-end">
                  <button className={primaryBtn} onClick={() => setStep(draft.kind === "text" ? 3 : 2)}>
                    {draft.kind === "text" ? "仕上げへ" : "画像へ"}
                    <Icon name="right" />
                  </button>
                </div>
              )}
            </>
          )}

          {step === 2 && view && draft && (
            <>
              <CharacterDialog
                ashura={draft.images?.some((i) => i.photoId) ? "写真はそのままに、文字だけを重ねたぞ。置き場所や色を変えると、すぐ入れ直すのじゃ。" : "画像は 1 枚ずつ作るのじゃ。気に入らない 1 枚だけ作り直すこともできる。"}
                mobuta="画像は「見せた方が早い」ときだけ、だったよね。"
                ashuraSrc="/characters/ashura_think.png"
                mobutaSrc="/characters/mobuta_idea.png"
              />
              <ImagesStep view={view} onChanged={() => loadView(view.job.jobId)} onError={setError} />
              <div className="flex justify-between">
                <button className={secondaryBtn} onClick={() => setStep(1)}>
                  <Icon name="left" />
                  下書きへ
                </button>
                <button className={primaryBtn} onClick={() => setStep(3)}>
                  仕上げへ
                  <Icon name="right" />
                </button>
              </div>
            </>
          )}

          {step === 3 && view && draft && (
            <>
              <CharacterDialog
                ashura="これが Threads に出る形じゃ。問題がなければ下書きの完成じゃ。"
                mobuta="本文をコピーして、Threads に貼れば投稿できるね！"
                ashuraSrc="/characters/ashura_happy.png"
                mobutaSrc="/characters/mobuta_happy.png"
              />
              <FinishStep
                view={view}
                onChanged={() => loadView(view.job.jobId).then(() => loadJobs())}
                onError={setError}
                onDuplicate={async () => {
                  try {
                    const r = await api<{ jobId: string }>("POST", `/api/jobs/${view.job.jobId}/duplicate`);
                    await openJob(r.jobId);
                    setStep(1);
                    loadJobs();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              />
              <div className="flex justify-start">
                <button className={secondaryBtn} onClick={() => setStep(draft.kind === "text" ? 1 : 2)}>
                  <Icon name="left" />
                  戻る
                </button>

              </div>
            </>
          )}

          <DraftList
            jobs={jobs}
            currentId={jobId}
            onOpen={openJob}
            onNew={newJob}
            onDelete={async (id) => {
              if (!window.confirm("この下書きを消しますか？（保存した投稿パッケージのフォルダは残ります）")) return;
              try {
                await api("POST", `/api/jobs/${id}/delete`);
                if (id === jobId) newJob();
                loadJobs();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          />
        </div>
      </main>
    </>
  );
}

// ---- 状態の案内 --------------------------------------------------------------

function StatusBanners({ status, onActivated }: { status: Status; onActivated: () => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const free = status.entitlement.mode === "free";
  const activate = async () => {
    if (!email.trim() || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await api<{ activated: boolean; message: string }>("POST", "/api/activate", { email: email.trim() });
      setNotice({ ok: r.activated, text: r.message });
      if (r.activated) onActivated();
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      {!status.codex.loggedIn && (
        <Notice kind="error">
          Codex にログインできていません。Codex を開いて ChatGPT のアカウントでログインしてから、この画面を読み込み直してください。
        </Notice>
      )}
      {status.brand?.blank && (
        <Notice kind="warn">
          あなたのお店や活動が、まだ書かれていません。Codex に「発信者の情報を書いて。わたしは〇〇です」と伝えてください。
        </Notice>
      )}
      {free && (
      <section className="rounded-3xl border-2 border-orange-400 bg-white px-5 py-4 space-y-3">
          {/* 会員でないときは、いつも上に「会員専用」の案内を出す（作ったものを見る・保存する・消すはできる） */}
          <p className="flex items-center gap-3 text-lg font-bold text-stone-900 leading-[1.8]">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-orange-500">
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            <span>会員専用です。作ったものは、そのまま残っています</span>
          </p>
          <div className="flex gap-3 flex-wrap items-center">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") activate();
              }}
              placeholder="会員のメールアドレス"
              className="flex-1 min-w-[220px] rounded-xl border border-stone-300 bg-white px-5 py-3 text-lg shadow-[inset_0_2px_4px_rgba(0,0,0,0.07)] focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <button onClick={activate} disabled={busy || !email.trim()} className={primaryBtn}>
              {busy ? "認証中…" : "認証"}
            </button>
            <a href={status.entitlement.joinUrl || "https://service.if-juku.net/Ashura"} target="_blank" rel="noopener noreferrer" className={secondaryBtn}>
              会員に戻る
            </a>
          </div>
        {notice && <Notice kind={notice.ok ? "ok" : "warn"}>{notice.text}</Notice>}
      </section>
      )}
    </div>
  );
}

// ---- Step 1: ブリーフ ---------------------------------------------------------

function BriefForm({ onCreated, onError }: { onCreated: (id: string) => void; onError: (m: string) => void }) {
  const [b, setB] = useState<Brief>({ theme: "", audience: "", tone: "親しみやすく・具体的に", kind: "text", slideCount: 5 });
  const [linkUrl, setLinkUrl] = useState("");
  const [linkPlace, setLinkPlace] = useState<"body" | "reply">("reply");
  const [busy, setBusy] = useState(false);
  const [usePhotos, setUsePhotos] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const submit = async () => {
    if (!b.theme.trim() || busy) return;
    if (usePhotos && photos.length === 0) {
      onError("写真を 1 枚以上選んでください");
      return;
    }
    setBusy(true);
    try {
      const brief: Brief = { ...b, link: linkUrl.trim() ? { url: linkUrl.trim(), place: linkPlace } : undefined };
      if (usePhotos) brief.photoMode = true;
      if (brief.kind !== "carousel" || usePhotos) delete brief.slideCount;
      const r = await api<{ jobId: string }>("POST", "/api/jobs", { brief });
      if (usePhotos) {
        for (const [i, f] of photos.entries()) {
          setProgress(`写真を取り込んでいます（${i + 1} / ${photos.length}）…`);
          await uploadPhoto(r.jobId, f);
        }
      }
      setProgress(null);
      onCreated(r.jobId);
    } catch (e) {
      setProgress(null);
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-5">
      <Field label="テーマ" hint="何について投稿するか。具体的なほど良くなります">
        <textarea className={inputCls} rows={4} value={b.theme} onChange={(e) => setB({ ...b, theme: e.target.value })} placeholder="例: 米粉のシフォンケーキが、しっとりする理由" />
      </Field>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="誰に向けて">
          <input className={inputCls} value={b.audience ?? ""} onChange={(e) => setB({ ...b, audience: e.target.value })} placeholder="空なら おまかせ" />
        </Field>
        <Field label="トーン">
          <input className={inputCls} value={b.tone ?? ""} onChange={(e) => setB({ ...b, tone: e.target.value })} />
        </Field>
      </div>
      {!usePhotos && (
      <Field label="形式" hint="Threads は文章が中心。画像は AI が描きます">
        <div className="flex gap-2 flex-wrap">
          {(["text", "image", "carousel"] as Kind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setB({ ...b, kind: k })}
              aria-pressed={b.kind === k}
              className={`inline-flex items-center gap-2 min-h-[48px] px-5 py-2 rounded-full border text-lg font-semibold whitespace-nowrap active:translate-y-[2px] ${b.kind === k ? "bg-orange-500 text-white border-orange-500 shadow-[0_3px_0_#c2410c]" : "bg-white border-stone-300 text-stone-800 shadow-[0_3px_0_#d6d3d1]"}`}
            >
              <Icon name={k === "text" ? "text" : k === "image" ? "image" : "images"} />
              {KIND_LABEL[k]}
            </button>
          ))}
          {b.kind === "carousel" && (
            <select className="rounded-full border border-stone-300 px-4 py-2.5 text-lg bg-white shadow-[0_3px_0_#d6d3d1]" value={b.slideCount} onChange={(e) => setB({ ...b, slideCount: Number(e.target.value) })}>
              {Array.from({ length: 9 }, (_, i) => i + 2).map((n) => (
                <option key={n} value={n}>
                  {n} 枚
                </option>
              ))}
            </select>
          )}
        </div>
      </Field>
      )}
      <details className="group rounded-2xl border border-stone-300 bg-stone-50">
        <summary className="flex items-center justify-between gap-3 cursor-pointer list-none px-5 py-3 text-lg font-semibold text-stone-800 [&::-webkit-details-marker]:hidden">
          <span>もっと細かく伝える</span>
          <span className="flex items-center gap-1 text-base text-orange-600 whitespace-nowrap">
            ひらく
            <Icon name="open" className="transition group-open:rotate-90" />
          </span>
        </summary>
        <div className="px-5 pb-5 pt-2 space-y-5">
      <Field label="自分の写真を使う" hint="写真はそのままに、上に文字を重ねます">
        <div className="space-y-3">
          <label className="inline-flex items-center gap-2 text-base">
            <input type="checkbox" checked={usePhotos} onChange={(e) => setUsePhotos(e.target.checked)} className="w-5 h-5 accent-orange-500" />
            自分の写真に文字を入れて投稿する
          </label>
          {usePhotos && (
            <div className="space-y-2">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                multiple
                onChange={(e) => setPhotos(Array.from(e.target.files ?? []).slice(0, 10))}
                className="block text-base"
              />
              <p className="text-base text-stone-600">1〜10 枚まで。2 枚以上ならカルーセルになります。</p>
              {photos.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {photos.map((f, i) => (
                    <li key={`${f.name}-${i}`} className="px-1 text-base text-stone-700">
                      {i + 1}. {f.name}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </Field>
      <Field label="トピックタグの希望（任意）" hint="空なら AI が選びます">
        <input className={inputCls} value={b.topicTagHint ?? ""} onChange={(e) => setB({ ...b, topicTagHint: e.target.value })} placeholder="例: 米粉スイーツ" />
      </Field>
      <Field label="リンク（任意）" hint="本文の最後か、自分への返信に付けられます">
        <div className="flex gap-2 flex-wrap">
          <input className={`${inputCls} flex-1 min-w-[240px]`} value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://..." />
          <select className={selectCls} value={linkPlace} onChange={(e) => setLinkPlace(e.target.value as "body" | "reply")}>
            <option value="reply">自分への返信に置く</option>
            <option value="body">本文の最後に付ける</option>
          </select>
        </div>
      </Field>
      <Field label="補足（任意）" hint="入れたい事実・数字・避けたい表現など">
        <textarea className={inputCls} rows={2} value={b.notes ?? ""} onChange={(e) => setB({ ...b, notes: e.target.value })} />
      </Field>
        </div>
      </details>
      <div className="flex justify-end">
        {progress && <span className="text-base text-stone-600 self-center mr-3">{progress}</span>}
        <button className={primaryBtn} disabled={!b.theme.trim() || busy} onClick={submit}>
          <Icon name="pen" />
          {busy ? "準備中…" : "下書きを作る"}
        </button>
      </div>
    </div>
  );
}

// ---- 進み具合 ---------------------------------------------------------------

function Progress({ logs, purpose, onCancel }: { logs: LogLine[]; purpose?: string; onCancel: () => void }) {
  // 今回の作業の進み具合だけを出す（前の回の「終わりました」を出さない）
  const from = logs.findLastIndex((l) => l.kind === "done" || l.kind === "error");
  const last = logs.slice(from + 1).at(-1);
  return (
    <Card
      step="作成中"
      title={purpose === "images" ? "画像を作っています" : "下書きを作っています"}
      right={
        <button className={secondaryBtn} onClick={onCancel}>
          <Icon name="stop" />
          止める
        </button>
      }
    >
      <AshuraThinking message={purpose === "images" ? "画像を描いています（1 枚 1〜3 分）" : "文章を考えています"} sub={last?.message} />
    </Card>
  );
}

// ---- Step 2: 構成（チャットと下書きの編集）-----------------------------------

function OutlineStep({ view, onChanged, onError }: { view: JobView; onChanged: () => void; onError: (m: string) => void }) {
  const job = view.job;
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  // 手で直して保存した版（保存すると編集欄を作り直すので、「保存しました」の印はここで持つ）
  const [savedRevision, setSavedRevision] = useState<number | null>(null);
  const editable = job.state === "draft" && !view.running;

  const send = async () => {
    if (sending || view.running) return;
    setSending(true);
    try {
      await api("POST", `/api/jobs/${job.jobId}/outline`, { message: message.trim() || null });
      setMessage("");
      onChanged();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Card step="2" title="言葉で直す">
        <div ref={(el) => { if (el) el.scrollTop = el.scrollHeight; }} className="space-y-3 max-h-[30rem] overflow-auto pr-1">
          {job.chat.length === 0 && !view.running && <p className="text-stone-600 text-lg">まだ会話はありません。</p>}
          {job.chat.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-lg leading-[1.8] whitespace-pre-wrap ${m.role === "user" ? "bg-violet-100 border border-violet-200 text-stone-800" : "bg-amber-50 border border-amber-200 text-stone-800"}`}>
                {m.text}
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <textarea
            className={`${inputCls} flex-1`}
            rows={2}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={job.draft ? "例: もっと短く。最後の問いかけを変えて" : "空のままで作れます"}
            disabled={!editable || sending}
          />
          <button className={primaryBtn} disabled={!editable || sending} onClick={send}>
            <Icon name="send" />
            {job.draft ? "直してもらう" : "作る"}
          </button>
        </div>
      </Card>
      {job.draft && <DraftEditor key={`${job.jobId}:${job.draftRevision}`} view={view} justSaved={savedRevision === job.draftRevision} onSaved={setSavedRevision} onChanged={onChanged} onError={onError} />}
    </>
  );
}

/** 下書きの編集欄。版が変わるたびに作り直す（key に版を入れる） */
function DraftEditor({ view, justSaved, onSaved, onChanged, onError }: { view: JobView; justSaved: boolean; onSaved: (revision: number) => void; onChanged: () => void; onError: (m: string) => void }) {
  const job = view.job;
  const [edit, setEdit] = useState<Draft | null>(job.draft);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const editable = job.state === "draft" && !view.running;

  const save = async () => {
    if (!edit) return;
    setSaving(true);
    try {
      const clean: Draft = { ...edit };
      if (!clean.topicTag?.trim()) delete clean.topicTag;
      if (!clean.selfReplyText?.trim()) delete clean.selfReplyText;
      if (!clean.link?.url?.trim()) delete clean.link;
      const v = await api<JobView>("PUT", `/api/jobs/${job.jobId}`, { draft: clean, expectedRevision: job.draftRevision });
      // 写真の枠の文字や置き場所を変えたら、その場で入れ直す
      if (v.job.draft?.images?.some((i) => i.photoId && i.revision === null)) {
        const r = await api<{ errors: Array<{ slot: number; reason: string }> }>("POST", `/api/jobs/${job.jobId}/render`, { slots: null });
        if (r.errors.length) onError(r.errors.map((e) => `${e.slot} 枚目: ${e.reason}`).join(" / "));
      }
      setDirty(false);
      onSaved(v.job.draftRevision);
      onChanged();
    } catch (e) {
      const err = e as ApiError;
      onError(err.issues?.length ? err.issues.map((i) => i.message).join(" / ") : err.message);
    } finally {
      setSaving(false);
    }
  };

  const set = (patch: Partial<Draft>) => {
    if (!edit) return;
    setEdit({ ...edit, ...patch });
    setDirty(true);
  };
  const setImg = (slot: number, patch: Partial<DraftImage>) => {
    if (!edit?.images) return;
    set({ images: edit.images.map((i) => (i.slot === slot ? { ...i, ...patch } : i)) });
  };

  const textCount = edit ? countChars(edit.text) : 0;

  return (
    <>
      {edit && (
        <Card step="下書き" title="できた文章">
          <Field label="本文" hint="目安 150〜300 字・上限 500 字">
            <textarea className={`${inputCls} leading-[1.8] min-h-[14rem] [field-sizing:content]`} rows={8} value={edit.text} disabled={!editable} onChange={(e) => set({ text: e.target.value })} />
            <span className={`block text-right text-base ${textCount > 500 ? "text-rose-600 font-bold" : textCount > 480 ? "text-amber-600" : "text-stone-500"}`}>{textCount} / 500 字</span>
          </Field>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="トピックタグ" hint="1 つだけ。# は付けません">
              <input className={inputCls} value={edit.topicTag ?? ""} disabled={!editable} onChange={(e) => set({ topicTag: e.target.value.replace(/^#/, "") })} />
            </Field>
            <Field label="返信できる人">
              <select className={inputCls} value={edit.replyControl ?? "everyone"} disabled={!editable} onChange={(e) => set({ replyControl: e.target.value })}>
                {REPLY_CONTROLS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="自分への返信（任意）" hint="補足やリンクの説明など">
            <textarea className={inputCls} rows={2} value={edit.selfReplyText ?? ""} disabled={!editable} onChange={(e) => set({ selfReplyText: e.target.value })} />
          </Field>
          <Field label="リンク（任意）">
            <div className="flex gap-2 flex-wrap">
              <input
                className={`${inputCls} flex-1 min-w-[240px]`}
                value={edit.link?.url ?? ""}
                disabled={!editable}
                onChange={(e) => set({ link: { url: e.target.value, place: edit.link?.place ?? "reply" } })}
                placeholder="https://..."
              />
              <select
                className={selectCls}
                value={edit.link?.place ?? "reply"}
                disabled={!editable}
                onChange={(e) => set({ link: { url: edit.link?.url ?? "", place: e.target.value as "body" | "reply" } })}
              >
                <option value="reply">自分への返信に置く</option>
                <option value="body">本文の最後に付ける</option>
              </select>
            </div>
          </Field>
          {edit.images && edit.images.length > 0 && (
            <div className="space-y-3">
              <div className="text-lg font-semibold text-stone-800">画像の中身（{edit.images.length} 枚）</div>
              {edit.images.map((img) => (
                <div key={img.slot} className="rounded-2xl border border-stone-200 bg-stone-50/60 p-3 space-y-2">
                  <div className="flex items-center gap-3">
                    {img.photoId && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photoUrl(job.jobId, img.photoId)} alt="" className="w-14 h-14 rounded-lg object-cover border border-stone-200" />
                    )}
                    <div className="text-base font-semibold text-stone-700">
                      {img.slot} 枚目{img.photoId ? "（あなたの写真に文字を重ねる）" : "（AI が描く）"}
                    </div>
                  </div>
                  <span className="block text-base text-stone-600">絵に入れる見出し</span>
                  <input className={inputCls} value={img.headline ?? ""} disabled={!editable} onChange={(e) => setImg(img.slot, { headline: e.target.value })} placeholder="見出し（15 字以内）" />
                  <span className="block text-base text-stone-600">絵に入れる補足</span>
                  <textarea className={`${inputCls} [field-sizing:content]`} rows={2} value={img.body ?? ""} disabled={!editable} onChange={(e) => setImg(img.slot, { body: e.target.value })} placeholder="補足" />
                  {img.photoId ? (
                    <PhotoControls img={img} disabled={!editable} onChange={(patch) => setImg(img.slot, patch)} />
                  ) : (
                    <>
                      <span className="block text-base text-stone-600">どんな絵にするか</span>
                      <textarea className={`${inputCls} [field-sizing:content]`} rows={2} value={img.prompt ?? ""} disabled={!editable} onChange={(e) => setImg(img.slot, { prompt: e.target.value })} placeholder="絵柄の指示" />
                    </>
                  )}
                  <span className="block text-base text-stone-600">絵の説明（読み上げ用）</span>
                  <textarea className={`${inputCls} [field-sizing:content]`} rows={2} value={img.altText ?? ""} disabled={!editable} onChange={(e) => setImg(img.slot, { altText: e.target.value })} placeholder="代替テキスト（読み上げ用の説明）" />
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center justify-end gap-3 flex-wrap">
            {justSaved && !dirty && (
              <span className="flex items-center gap-1 text-base font-semibold text-emerald-700">
                <Icon name="check" />
                保存しました
              </span>
            )}
            {dirty && <span className="text-base text-amber-700">まだ保存していません</span>}
            <button className={primaryBtn} disabled={!editable || !dirty || saving} onClick={save}>
              <Icon name="check" />
              {saving ? "保存中…" : "直した文を保存"}
            </button>
          </div>
        </Card>
      )}
    </>
  );
}

// ---- Step 3: 画像 -------------------------------------------------------------

function ImagesStep({ view, onChanged, onError }: { view: JobView; onChanged: () => void; onError: (m: string) => void }) {
  const job = view.job;
  const draft = job.draft!;
  const images = draft.images ?? [];
  const missing = images.filter((i) => i.revision === null).length;
  const missingAi = images.filter((i) => i.revision === null && !i.photoId).length;
  const missingPhotos = images.filter((i) => i.revision === null && i.photoId).length;
  /** 写真の枠に文字を入れる（その場で数秒） */
  const render = async (slots: number[] | null) => {
    try {
      const r = await api<{ rendered: Array<{ slot: number }>; errors: Array<{ slot: number; reason: string }> }>("POST", `/api/jobs/${job.jobId}/render`, { slots });
      if (r.errors.length) onError(r.errors.map((e) => `${e.slot} 枚目: ${e.reason}`).join(" / "));
      onChanged();
    } catch (e) {
      onError((e as Error).message);
    }
  };
  /** 写真の置き場所などを変えて、すぐ入れ直す */
  const restyle = async (slot: number, patch: Partial<DraftImage>) => {
    try {
      const d: Draft = { ...draft, images: images.map((i) => (i.slot === slot ? { ...i, ...patch } : i)) };
      await api("PUT", `/api/jobs/${job.jobId}`, { draft: d, expectedRevision: job.draftRevision });
      await render([slot]);
    } catch (e) {
      onError((e as Error).message);
    }
  };
  const editable = job.state === "draft" && !view.running;
  const start = async (slots: number[] | null) => {
    try {
      await api("POST", `/api/jobs/${job.jobId}/images`, { slots });
      onChanged();
    } catch (e) {
      onError((e as Error).message);
    }
  };
  /** 前に作った版に戻す（その枠の画像の版を選び直して保存） */
  const choose = async (slot: number, revision: number) => {
    try {
      const d: Draft = { ...draft, images: images.map((i) => (i.slot === slot ? { ...i, revision } : i)) };
      await api("PUT", `/api/jobs/${job.jobId}`, { draft: d, expectedRevision: job.draftRevision });
      onChanged();
    } catch (e) {
      onError((e as Error).message);
    }
  };
  return (
    <Card step="3" title="画像を作る" right={<span className="text-base text-stone-600 whitespace-nowrap">{images.length - missing} / {images.length} 枚</span>}>
      <div className={`grid gap-4 ${images.length === 1 ? "grid-cols-1 max-w-sm mx-auto" : "grid-cols-2 sm:grid-cols-3"}`}>
        {images.map((img) => (
          <div key={img.slot} className="rounded-2xl border border-stone-300 bg-white overflow-hidden">
            <div className="aspect-[4/5] bg-stone-100 flex items-center justify-center">
              {img.revision ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={mediaUrl(job.jobId, img.slot, img.revision)} alt={img.altText ?? `${img.slot} 枚目`} className="w-full h-full object-cover" />
              ) : (
                <span className="flex flex-col items-center gap-2 text-stone-400 text-base"><Icon name="image" size={40} />まだありません</span>
              )}
            </div>
            <div className="p-3 space-y-2">
              <div className="text-base font-semibold text-stone-800 truncate">
                {img.slot}. {img.headline ?? ""}
              </div>
              {img.photoId ? (
                <>
                  <PhotoControls img={img} disabled={!editable} compact onChange={(patch) => restyle(img.slot, patch)} />
                  <button className={`${secondaryBtn} w-full`} disabled={!editable} onClick={() => render([img.slot])}>
                    {img.revision ? "文字を入れ直す" : "文字を入れる"}
                  </button>
                </>
              ) : (
                <button className={`${secondaryBtn} w-full`} disabled={!editable} onClick={() => start([img.slot])}>
                  <Icon name={img.revision ? "refresh" : "image"} />
                  {img.revision ? "作り直す" : "この 1 枚を作る"}
                </button>
              )}
              {job.images.filter((x) => x.slot === img.slot).length > 1 && (
                <div className="flex gap-1 flex-wrap pt-1" title="前に作った版を選べます">
                  {job.images
                    .filter((x) => x.slot === img.slot)
                    .map((x) => (
                      <button
                        key={x.revision}
                        disabled={!editable || x.revision === img.revision}
                        onClick={() => choose(img.slot, x.revision)}
                        className={`w-9 h-11 rounded-md overflow-hidden border-2 ${x.revision === img.revision ? "border-orange-500" : "border-transparent opacity-70 hover:opacity-100"}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={mediaUrl(job.jobId, x.slot, x.revision)} alt={`版 ${x.revision}`} className="w-full h-full object-cover" />
                      </button>
                    ))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-3 flex-wrap">
        {missingPhotos > 0 && (
          <button className={primaryBtn} disabled={!editable} onClick={() => render(null)}>
            写真 {missingPhotos} 枚に文字を入れる
          </button>
        )}
        {missingAi > 0 && (
          <button className={primaryBtn} disabled={!editable} onClick={() => start(null)}>
            <Icon name="image" />
            {missingAi} 枚を AI で作る
          </button>
        )}
        {missing === 0 && (
          <span className="flex items-center gap-2 text-lg font-semibold text-emerald-700">
            <Icon name="check" />
            画像ができました
          </span>
        )}
      </div>
    </Card>
  );
}

/** 写真の枠の、文字の置き場所・色・切り抜き */
function PhotoControls({ img, disabled, compact, onChange }: { img: DraftImage; disabled: boolean; compact?: boolean; onChange: (patch: Partial<DraftImage>) => void }) {
  const cls = compact ? `${selectCls} w-full text-sm py-1.5` : selectCls;
  return (
    <div className={compact ? "space-y-1" : "flex gap-2 flex-wrap"}>
      <select className={cls} value={img.layout ?? "bottom"} disabled={disabled} onChange={(e) => onChange({ layout: e.target.value as Layout })} aria-label="文字の置き場所">
        {LAYOUT_OPTIONS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <select className={cls} value={img.tone ?? "dark"} disabled={disabled} onChange={(e) => onChange({ tone: e.target.value as Tone })} aria-label="文字の色">
        {TONE_OPTIONS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <select className={cls} value={img.focus ?? "center"} disabled={disabled} onChange={(e) => onChange({ focus: e.target.value as Focus })} aria-label="写真の切り抜き">
        {FOCUS_OPTIONS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

// ---- Step 4: 仕上げ（Threads 風のプレビュー）------------------------------

function FinishStep({ view, onDuplicate, onChanged, onError }: { view: JobView; onDuplicate: () => void; onChanged: () => void; onError: (m: string) => void }) {
  const { job, final, issues, readiness, counts } = view;
  const ok = issues.length === 0 && readiness.length === 0;
  const images = useMemo(() => (final?.main.images ?? []).filter((i) => i.revision !== null), [final]);
  if (!final) return null;
  return (
    <Card step="4" title="仕上がりを確かめる">
      {ok ? <Notice kind="ok">下書きができました。文字数などの決まりも大丈夫です。</Notice> : null}
      {issues.map((i, k) => (
        <Notice key={`i${k}`} kind="error">
          {i.field.startsWith("reply") ? "返信: " : "本文: "}
          {i.message}
        </Notice>
      ))}
      {readiness.map((i, k) => (
        <Notice key={`r${k}`} kind="warn">
          {i.message}
        </Notice>
      ))}

      <div className="rounded-3xl border border-stone-300 bg-white p-4 sm:p-5">
        <div className="flex gap-3">
          <div className="shrink-0 w-11 h-11 rounded-full bg-stone-200 text-stone-500 flex items-center justify-center">
            <Icon name="user" size={26} />
          </div>
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center gap-x-2 flex-wrap text-base">
              <span className="font-bold text-stone-900 whitespace-nowrap">あなたのアカウント</span>
              {final.main.topicTag && <span className="text-stone-500">› {final.main.topicTag}</span>}
            </div>
            <div className="whitespace-pre-wrap text-lg leading-[1.8] text-stone-900 break-words">{final.main.text}</div>
            {images.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {images.map((i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={i.slot} src={mediaUrl(job.jobId, i.slot, i.revision!)} alt={i.altText ?? ""} className={`${images.length === 1 ? "w-full max-w-sm" : "w-44"} aspect-[4/5] object-cover rounded-xl border border-stone-200`} />
                ))}
              </div>
            )}
            <div className="text-base text-stone-500">
              返信できる人: {REPLY_CONTROLS.find(([v]) => v === final.main.replyControl)?.[1] ?? final.main.replyControl}
            </div>
          </div>
        </div>
        {final.reply && (
          <div className="flex gap-3 mt-4 pl-6 border-l-2 border-stone-200 ml-5">
            <div className="flex-1 min-w-0 space-y-1">
              <div className="text-base font-bold text-stone-700">あなたのアカウント（自分への返信）</div>
              <div className="whitespace-pre-wrap text-lg leading-[1.8] text-stone-800 break-words">{final.reply.text}</div>
            </div>
          </div>
        )}
      </div>

      {counts && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-base text-stone-600">
          <span className={counts.main > 500 ? "text-rose-700 font-bold" : ""}>本文 {counts.main} / 500 字</span>
          {final.reply && <span>返信 {counts.reply} / 500 字</span>}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        <CopyButton label="本文をコピー" text={final.main.text} />
        {final.reply && <CopyButton label="返信をコピー" text={final.reply.text} />}
        <button className={secondaryBtn} onClick={onDuplicate}>
          <Icon name="images" />
          複製して別の案
        </button>
      </div>

      <PackagePanel view={view} ready={ok} onChanged={onChanged} onError={onError} />
    </Card>
  );
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className={secondaryBtn}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* クリップボードが使えない環境 */
        }
      }}
    >
      <Icon name={done ? "check" : "copy"} />
      {done ? "コピーしました" : label}
    </button>
  );
}

/** 投稿パッケージ（ローカル保存）。投稿（アップロード）は次の段階でこのパッケージを使う */
function PackagePanel({ view, ready, onChanged, onError }: { view: JobView; ready: boolean; onChanged: () => void; onError: (m: string) => void }) {
  const job = view.job;
  const exp = view.export;
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api("POST", `/api/jobs/${job.jobId}/export`);
      onChanged();
    } catch (e) {
      const err = e as ApiError;
      onError(err.issues?.length ? err.issues.map((i) => i.message).join(" / ") : err.message);
    } finally {
      setBusy(false);
    }
  };
  const open = async () => {
    try {
      await api("POST", `/api/jobs/${job.jobId}/open-folder`);
    } catch (e) {
      onError((e as Error).message);
    }
  };
  return (
    <div className="rounded-2xl bg-amber-50 p-4 sm:p-5 space-y-3">
      <div className="flex items-center gap-2 text-xl font-bold text-stone-900">
        <Icon name="folder" size={24} className="text-orange-600" />
        パソコンに保存する
      </div>
      <p className="text-base text-stone-700 leading-[1.8]">本文と画像を、ひとつのフォルダにまとめます。インターネットには何も送りません。</p>
      {exp && (
        <div className="text-base font-semibold text-stone-800">
          <Icon name="check" className="inline-block align-[-4px] mr-1 text-emerald-700" />
          「{folderLabel(exp.dir)}」フォルダに保存しました
        </div>
      )}
      <p className="text-base text-stone-700 leading-[1.8]">投稿するときは「本文をコピー」を押して、Threads に貼ります。</p>
      {exp?.stale && <Notice kind="warn">保存した後に下書きを直しています。もう一度保存すると、同じフォルダが今の内容に更新されます。</Notice>}
      <div className="flex flex-wrap gap-3 justify-end">
        {exp && (
          <>
            <button className={secondaryBtn} onClick={open}>
              <Icon name="folder" />
              フォルダを開く
            </button>
            <a className={secondaryBtn} href={`/api/jobs/${job.jobId}/export.zip`}>
              <Icon name="save" />
              ZIP で保存
            </a>
          </>
        )}
        <button className={primaryBtn} disabled={!ready || busy || view.running || job.state !== "draft"} onClick={save}>
          <Icon name="save" />
          {busy ? "保存中…" : exp ? (exp.stale ? "今の内容で保存し直す" : "もう一度保存") : "パソコンに保存"}
        </button>
      </div>
    </div>
  );
}

// ---- 下書きの一覧 -------------------------------------------------------------

function DraftList({
  jobs,
  currentId,
  onOpen,
  onNew,
  onDelete,
}: {
  jobs: JobSummary[];
  currentId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
}) {
  return (
    <section className="space-y-3 pt-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-2xl font-bold text-stone-900">下書きの一覧</h2>
        <button className={secondaryBtn} onClick={onNew}>
          <Icon name="plus" />
          新しく作る
        </button>
      </div>
      {jobs.length === 0 && <p className="text-stone-600 text-lg">まだ下書きはありません。</p>}
      <ul className="space-y-2">
        {jobs.map((j) => (
          <li key={j.jobId} className="flex items-stretch gap-2">
            <button
              onClick={() => onOpen(j.jobId)}
              className={`flex-1 min-w-0 flex items-center gap-3 text-left rounded-2xl border px-4 py-3 bg-white shadow-[0_3px_0_#d6d3d1] hover:bg-stone-50 active:translate-y-[2px] ${j.jobId === currentId ? "border-orange-500 border-2" : "border-stone-300"}`}
            >
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-3 text-base text-stone-500">
                  <span className="whitespace-nowrap">{new Date(j.updatedAt).toLocaleDateString("ja-JP")}</span>
                  {j.kind && <span className="whitespace-nowrap">{KIND_LABEL[j.kind]}</span>}
                  {j.source === "cli" && <span className="whitespace-nowrap text-sky-800">おまかせで作成</span>}
                  {j.state === "frozen" && <span className="whitespace-nowrap">投稿処理済み</span>}
                </span>
                <span className="block text-lg font-semibold text-stone-900 truncate">{j.theme ?? "（テーマなし）"}</span>
                {j.preview && <span className="block text-base text-stone-600 truncate">{j.preview}</span>}
              </span>
              <span className="flex items-center gap-1 text-base font-semibold text-orange-600 whitespace-nowrap">
                ひらく
                <Icon name="open" />
              </span>
            </button>
            {j.state === "draft" && (
              <button
                onClick={() => onDelete(j.jobId)}
                className="shrink-0 w-12 flex items-center justify-center rounded-2xl border border-stone-300 bg-white text-stone-500 shadow-[0_3px_0_#d6d3d1] hover:text-rose-600 hover:border-rose-300 active:translate-y-[2px]"
                title="この下書きを消す"
                aria-label="この下書きを消す"
              >
                <Icon name="trash" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
