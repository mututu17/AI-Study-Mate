'use client';

import { useEffect, useRef } from 'react';
import { BellRing, X } from 'lucide-react';
import { btn } from './ui';

export interface Reminder {
  count: number;
  /** 마지막 접속 후 지난 일수 */
  daysAway: number;
}

export default function ReminderModal({ reminder, onReview, onClose }: { reminder: Reminder; onReview: () => void; onClose: () => void }) {
  const reviewRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    reviewRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-5 backdrop-blur-sm" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-labelledby="reminder-title" onClick={event => event.stopPropagation()} className="relative w-full max-w-[380px] rounded-2xl bg-white p-6 text-center shadow-2xl">
      <button onClick={onClose} aria-label="닫기" className="absolute right-3 top-3 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X size={16} /></button>
      <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-indigo-50 text-indigo-600"><BellRing size={26} /></div>
      {reminder.daysAway >= 2 && <p className="mb-1 text-sm font-bold text-indigo-600">{reminder.daysAway}일 만이에요!</p>}
      <h2 id="reminder-title" className="text-lg font-extrabold">복습할 단어 {reminder.count}개가 기다리고 있어요</h2>
      <p className="mt-2 text-xs leading-relaxed text-slate-500">잊기 전에 다시 보면 훨씬 오래 기억에 남아요.</p>
      <div className="mt-6 flex flex-col gap-2">
        <button ref={reviewRef} onClick={onReview} className={`${btn.primary} py-3 text-sm`}>지금 복습하기</button>
        <button onClick={onClose} className={btn.ghost + ' justify-center'}>나중에</button>
      </div>
    </div>
  </div>;
}
