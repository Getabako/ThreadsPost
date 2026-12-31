"use client";
// 画面の部品（InstagramPost のデザインを踏襲）

import Image from "next/image";
import { useEffect, useState } from "react";

// 入力欄: 中が白く、内側の影でへこんで見える形（ボタンと見分ける）
export const inputCls =
  "w-full bg-white border border-stone-300 rounded-xl px-4 py-3 text-lg text-stone-800 shadow-[inset_0_2px_4px_rgba(0,0,0,0.07)] placeholder:text-stone-400 focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 transition";
// 押せるもの: 色を付け、下のふちの影で浮かせる。押すと沈む。押せないときは薄くして影を消す
export const primaryBtn =
  "inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-2.5 rounded-full text-lg font-bold whitespace-nowrap text-white bg-orange-500 shadow-[0_4px_0_#c2410c] hover:bg-orange-600 active:translate-y-[3px] active:shadow-[0_1px_0_#c2410c] transition disabled:opacity-40 disabled:shadow-none disabled:translate-y-0 disabled:cursor-not-allowed";
export const secondaryBtn =
  "inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-2.5 rounded-full text-base font-semibold whitespace-nowrap bg-white border border-stone-300 text-stone-800 shadow-[0_3px_0_#d6d3d1] hover:bg-stone-50 active:translate-y-[2px] active:shadow-[0_1px_0_#d6d3d1] transition disabled:opacity-40 disabled:shadow-none disabled:translate-y-0 disabled:cursor-not-allowed";

const ICONS = {
  pen: "M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z",
  send: "M22 2 11 13 M22 2l-7 20-4-9-9-4Z",
  right: "M5 12h14 M13 6l6 6-6 6",
  left: "M19 12H5 M11 6l-6 6 6 6",
  plus: "M12 5v14 M5 12h14",
  copy: "M9 9h11v11H9z M5 15H4V4h11v1",
  check: "M5 12l5 5L20 7",
  save: "M12 3v12 M7 10l5 5 5-5 M4 21h16",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13",
  image: "M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M9 9.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1Z",
  images: "M7 7h13v13H7z M4 16V4h12 M7 17l4-4 3 3 2-2 4 4",
  text: "M5 6h14 M5 11h14 M5 16h9",
  stop: "M7 7h10v10H7z",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7 M20 5v6h-6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M4 21a8 8 0 0 1 16 0",
  open: "M9 6l6 6-6 6",
} as const;
export type IconName = keyof typeof ICONS;

/** 線のアイコン（絵文字は使わない） */
export function Icon({ name, size = 20, className = "" }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      {ICONS[name].split(" M").map((d, i) => (
        <path key={i} d={i === 0 ? d : `M${d}`} />
      ))}
    </svg>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 bg-white/75 backdrop-blur border-b border-stone-200 shadow-sm">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-stone-900 text-white font-bold flex items-center justify-center text-sm tracking-wider">@</div>
          <div className="leading-tight">
            <div className="text-lg font-bold text-stone-800">Threads Post</div>
            <div className="text-sm text-stone-500 whitespace-nowrap">投稿の下書きを作る</div>
          </div>
        </div>
      </div>
    </header>
  );
}

export function SectionTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-full bg-amber-50 border border-amber-200 p-1 flex items-center justify-center overflow-hidden">
          <Image src="/characters/ashura_normal.png" alt="アシュラ" width={48} height={48} className="object-contain" />
        </div>
        <h1 className="text-3xl font-bold text-stone-900">{title}</h1>
      </div>
      {subtitle && <p className="text-lg text-stone-700 pl-1">{subtitle}</p>}
      <div className="border-b border-stone-200" />
    </div>
  );
}

export function CharacterDialog({
  ashura,
  mobuta,
  ashuraSrc = "/characters/ashura_normal.png",
  mobutaSrc = "/characters/mobuta_present.png",
}: {
  ashura: string;
  mobuta: string;
  ashuraSrc?: string;
  mobutaSrc?: string;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-end gap-3">
        <div className="shrink-0 w-14 h-14 rounded-full bg-amber-50 border border-amber-200 p-1 overflow-hidden">
          <Image src={ashuraSrc} alt="アシュラ" width={56} height={56} className="object-contain" />
        </div>
        <div className="max-w-[78%] bg-amber-50 border border-amber-200 rounded-2xl rounded-bl-sm px-4 py-3 text-lg leading-[1.8] text-stone-800">
          {ashura}
        </div>
      </div>
      <div className="flex flex-row-reverse items-end gap-3">
        <div className="shrink-0 w-14 h-14 rounded-full bg-violet-50 border border-violet-200 p-1 overflow-hidden">
          <Image src={mobutaSrc} alt="モブ太" width={56} height={56} className="object-contain" />
        </div>
        <div className="max-w-[78%] bg-violet-100 border border-violet-200 text-stone-800 rounded-2xl rounded-br-sm px-4 py-3 text-lg leading-[1.8]">
          {mobuta}
        </div>
      </div>
    </div>
  );
}

export function Card({ step, title, children, right }: { step: string; title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="relative bg-white rounded-3xl border border-stone-300 overflow-hidden">
      <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-orange-500" />
      <div className="pl-6 pr-4 sm:pl-8 sm:pr-7 py-6 space-y-5">
        <div className="space-y-3">
          <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
            <span className="text-xl md:text-2xl font-extrabold text-orange-500 whitespace-nowrap">{step}</span>
            <h2 className="text-2xl md:text-3xl font-extrabold text-stone-900">{title}</h2>
            {right && <div className="ml-auto">{right}</div>}
          </div>
          <div className="border-b border-stone-200" />
        </div>
        <div className="space-y-5">{children}</div>
      </div>
    </section>
  );
}

export function Stepper({ step, labels, onJump, maxReachable }: { step: number; labels: string[]; onJump: (i: number) => void; maxReachable: number }) {
  return (
    <div className="flex items-start sm:items-center gap-1 sm:gap-2">
      {labels.map((l, i) => {
        const active = i <= step;
        const can = i <= maxReachable;
        return (
          <div key={l} className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => can && onJump(i)}
              disabled={!can}
              aria-label={`${i + 1}. ${l}`}
              className={`flex items-center justify-center w-11 h-11 rounded-full text-lg font-bold ${
                active ? "bg-orange-500 text-white" : "bg-white border border-stone-300 text-stone-400"
              } ${can ? (active ? "shadow-[0_3px_0_#c2410c]" : "shadow-[0_3px_0_#d6d3d1]") : ""} disabled:cursor-not-allowed`}
            >
              {i + 1}
            </button>
            <span className={`text-sm sm:text-base whitespace-nowrap ${i === step ? "text-stone-900 font-bold" : "text-stone-500"}`}>{l}</span>
            {i < labels.length - 1 && <div className={`hidden sm:block flex-1 h-0.5 ${active ? "bg-orange-300" : "bg-stone-200"}`} />}
          </div>
        );
      })}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-2">
      <span className="block text-lg font-semibold text-stone-800">{label}</span>
      {hint && <span className="block text-base text-stone-500">{hint}</span>}
      {children}
    </label>
  );
}

export function AshuraThinking({ message = "アシュラが考えているのじゃ…", sub }: { message?: string; sub?: string }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-4 select-none">
      <div className="relative flex items-center justify-center" style={{ width: 96, height: 96 }}>
        <div className="absolute rounded-full bg-gradient-to-br from-amber-200 via-orange-200 to-rose-200 ashura-aura" style={{ width: 130, height: 130, filter: "blur(18px)" }} aria-hidden />
        <div className="relative ashura-float">
          <Image src="/characters/ashura_think.png" alt="考え中のアシュラ" width={96} height={96} className="object-contain drop-shadow-lg" />
        </div>
      </div>
      <div className="flex items-center gap-2.5 text-stone-700 font-semibold">
        <span className="text-base sm:text-lg">{message}</span>
        <span className="inline-flex items-end gap-1 h-4">
          <span className="w-1.5 h-1.5 rounded-full bg-orange-500 thinking-dot" />
          <span className="w-1.5 h-1.5 rounded-full bg-orange-500 thinking-dot" />
          <span className="w-1.5 h-1.5 rounded-full bg-orange-500 thinking-dot" />
        </span>
      </div>
      {sub && <div className="text-base text-stone-600 text-center max-w-xl">{sub}</div>}
      <div className="text-sm text-stone-500 tabular-nums">
        経過 {Math.floor(elapsed / 60).toString().padStart(2, "0")}:{(elapsed % 60).toString().padStart(2, "0")}
      </div>
    </div>
  );
}

export function Notice({ kind, children }: { kind: "ok" | "warn" | "error" | "info"; children: React.ReactNode }) {
  const cls = {
    ok: "bg-emerald-50 text-emerald-800 border-emerald-200",
    warn: "bg-amber-50 text-amber-900 border-amber-200",
    error: "bg-rose-50 text-rose-800 border-rose-200",
    info: "bg-sky-50 text-sky-900 border-sky-200",
  }[kind];
  return <div className={`rounded-xl border px-4 py-3 text-base leading-[1.8] ${cls}`}>{children}</div>;
}
