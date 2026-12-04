'use client';

import type { ReactNode } from 'react';
import { accuracy, isWeak } from '@/lib/srs';
import type { Word } from '@/storage/db';

export const btn = {
  primary: 'inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-indigo-200 transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none',
  secondary: 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-100 disabled:cursor-not-allowed disabled:opacity-40',
  ghost: 'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40',
  danger: 'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-400 transition hover:bg-rose-50 hover:text-rose-600'
};

/** 너비·세로 여백이 없는 입력칸 기본 스타일. 너비를 직접 줄 때 쓴다(w-full과 함께 쓰면 지정한 너비가 무시된다). */
export const inputBase = 'rounded-xl border border-slate-200 bg-[#fbfcfe] px-3.5 text-sm text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-indigo-300 focus:ring-4 focus:ring-indigo-50';
export const inputClass = `${inputBase} w-full py-2.5`;

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-[#eaecf2] bg-white p-5 shadow-[0_3px_14px_rgba(35,42,80,.03)] md:p-6 ${className}`}>{children}</section>;
}

export function Heading({ icon, title, subtitle }: { icon: ReactNode; title: string; subtitle: string }) {
  return <div className="mb-7">
    <div className="mb-2 flex items-center gap-2 text-indigo-600">{icon}<span className="text-[10px] font-bold uppercase tracking-widest">VOCA STUDY</span></div>
    <h1 className="text-[26px] font-extrabold tracking-tight md:text-[30px]">{title}</h1>
    <p className="mt-2 text-sm text-slate-500">{subtitle}</p>
  </div>;
}

const statColors: Record<string, string> = {
  indigo: 'bg-indigo-50 text-indigo-600',
  emerald: 'bg-emerald-50 text-emerald-600',
  amber: 'bg-amber-50 text-amber-600',
  orange: 'bg-orange-50 text-orange-600',
  rose: 'bg-rose-50 text-rose-600'
};

export function Stat({ icon, label, value, color }: { icon: ReactNode; label: string; value: string; color: keyof typeof statColors }) {
  return <div className="rounded-2xl border border-[#eaecf2] bg-white p-4">
    <div className={`mb-3 grid h-9 w-9 place-items-center rounded-xl ${statColors[color]}`}>{icon}</div>
    <div className="text-[11px] text-slate-400">{label}</div>
    <div className="mt-1 text-xl font-extrabold">{value}</div>
  </div>;
}

export function WeakBadge() {
  return <span className="rounded-md bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-700">취약</span>;
}

export function SoonBadge({ label = '준비 중' }: { label?: string }) {
  return <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">{label}</span>;
}

/** 학습 12회 · 오답 3회 · 정답률 75% */
export function WordStats({ word }: { word: Pick<Word, 'studyCount' | 'wrongCount'> }) {
  const rate = accuracy(word);
  return <span className="inline-flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
    <span>학습 {word.studyCount}회 · 오답 {word.wrongCount}회 · 정답률 {rate === null ? '-' : `${Math.round(rate * 100)}%`}</span>
    {isWeak(word) && <WeakBadge />}
  </span>;
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'success' | 'warn'; children: ReactNode }) {
  const tones = {
    info: 'bg-indigo-50/70 text-indigo-700',
    error: 'bg-rose-50 text-rose-700',
    success: 'bg-emerald-50 text-emerald-700',
    warn: 'bg-amber-50 text-amber-800'
  };
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl px-3.5 py-2.5 text-xs font-medium leading-relaxed ${tones[tone]}`}>{children}</div>;
}
