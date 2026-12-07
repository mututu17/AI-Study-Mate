'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronRight, Lightbulb, Play, RotateCcw, Square, Trophy, X } from 'lucide-react';
import type { ParaphraseOption, ParaphraseQuestion } from '@/lib/paraphrase';
import { recordParaphraseAnswer, type ParaphraseScope } from '@/storage/paraphrases';
import { Card, btn } from './ui';

export type ParaphraseRunMode = 'normal' | 'review' | 'retry';

/** 진행 중인 퀴즈 회차. 다른 화면에 다녀와도 이어서 풀 수 있도록 App에서 보관한다. */
export interface ParaphraseRun {
  sessionId: string;
  mode: ParaphraseRunMode;
  /** 출제 범위 세트 id (null이면 모든 세트) */
  scope: ParaphraseScope;
  scopeName: string;
  questions: ParaphraseQuestion[];
  index: number;
  picks: (number | null)[];
  finished: boolean;
}

export type SetParaphraseRun = (update: ParaphraseRun | null | ((previous: ParaphraseRun | null) => ParaphraseRun | null)) => void;

const MODE_LABEL: Record<ParaphraseRunMode, string> = { normal: '퀴즈', review: '오늘의 복습', retry: '틀린 쌍 다시 풀기' };

/** 원래 표현 → 바꿔 쓴 표현 · 뜻 */
function PairText({ word, paraphrase, meaning, strong = false }: { word: string; paraphrase: string; meaning: string; strong?: boolean }) {
  return <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
    <span className={strong ? 'font-bold' : ''}>{word}</span>
    <ArrowRight size={12} className="shrink-0 self-center opacity-60" aria-label="바꿔 쓰면" />
    <span className={strong ? 'font-bold' : ''}>{paraphrase}</span>
    {meaning && <span className="opacity-80">· {meaning}</span>}
  </span>;
}

/** 답한 뒤 보기마다 보여 주는 짝 (오답 보기로 나온 쌍도 함께 외우도록) */
const optionPair = (option: ParaphraseOption, forward: boolean) =>
  forward ? { word: option.partner, paraphrase: option.text, meaning: option.meaning } : { word: option.text, paraphrase: option.partner, meaning: option.meaning };

export function ParaphraseQuestionPanel({ run, setRun, onError }: { run: ParaphraseRun; setRun: SetParaphraseRun; onError: (message: string) => void }) {
  const question = run.questions[run.index];
  const picked = run.picks[run.index];
  const answered = picked !== null;
  const correct = answered && picked === question.answerIndex;
  const total = run.questions.length;
  const progress = Math.round(((run.index + (answered ? 1 : 0)) / total) * 100);
  const forward = question.direction === 'forward';
  const [hint, setHint] = useState(false);
  useEffect(() => { setHint(false); }, [run.sessionId, run.index]);

  const recorded = useRef(new Set<string>());
  const choose = useCallback((option: number) => {
    const key = `${run.sessionId}:${run.index}`;
    if (answered || recorded.current.has(key) || option < 0 || option >= question.options.length) return;
    recorded.current.add(key);
    const isCorrect = option === question.answerIndex;
    setRun(previous => previous && previous.picks[previous.index] === null
      ? { ...previous, picks: previous.picks.map((value, index) => index === previous.index ? option : value) }
      : previous);
    // 답 하나마다 바로 저장한다.
    recordParaphraseAnswer(question.pairId, isCorrect, run.sessionId).catch(cause => {
      console.error(cause);
      onError('학습 기록을 저장하지 못했어요. 저장 공간을 확인해 주세요.');
    });
  }, [answered, question, run.sessionId, run.index, setRun, onError]);

  const next = useCallback(() => {
    if (!answered) return;
    setRun(previous => previous && (previous.index + 1 < previous.questions.length
      ? { ...previous, index: previous.index + 1 }
      : { ...previous, finished: true }));
  }, [answered, setRun]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (/^[1-9]$/.test(event.key)) { event.preventDefault(); choose(Number(event.key) - 1); }
      else if (event.key === 'Enter' && answered) { event.preventDefault(); next(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [choose, next, answered]);

  const nextRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (answered) nextRef.current?.focus(); }, [answered]);

  const blank = <span aria-label="빈칸" className="inline-grid h-11 min-w-[72px] place-items-center rounded-xl border-2 border-dashed border-indigo-200 px-3 text-xl text-indigo-300">?</span>;
  const promptText = <span className="break-words text-[28px] font-extrabold leading-tight tracking-tight text-slate-900 md:text-[32px]">{question.prompt}</span>;

  return <div className="mx-auto max-w-[720px]">
    <div className="mb-3 flex items-center justify-between gap-2 text-xs">
      <span className="flex min-w-0 items-center gap-1 font-semibold text-slate-500">
        <span className="truncate">{MODE_LABEL[run.mode]} · {run.scopeName}</span>
        <span className="shrink-0">· <b className="text-slate-800">{run.index + 1}</b> / {total}</span>
      </span>
      <button onClick={() => setRun(previous => previous && { ...previous, finished: true })} className={`${btn.ghost} shrink-0`}><Square size={13} /> 그만 풀기</button>
    </div>
    <div className="mb-6 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${progress}%` }} /></div>
    <Card>
      <div className="mb-3 text-[11px] font-bold text-indigo-600">{forward ? '같은 뜻으로 바꿔 쓸 수 있는 표현을 고르세요' : '어떤 표현을 바꿔 쓴 것인지 고르세요'}</div>
      <h2 className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {forward ? <>{promptText}<ArrowRight size={22} className="text-indigo-400" aria-hidden />{blank}</> : <>{blank}<ArrowRight size={22} className="text-indigo-400" aria-hidden />{promptText}</>}
      </h2>
      <div className="mb-5 mt-3 min-h-[30px] text-sm">
        {question.meaning && (hint || answered
          ? <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-amber-800"><Lightbulb size={14} /> {question.meaning}</span>
          : <button onClick={() => setHint(true)} className={btn.ghost}><Lightbulb size={14} /> 뜻 힌트</button>)}
      </div>
      <div className="space-y-2.5">
        {question.options.map((option, index) => {
          const isAnswer = index === question.answerIndex;
          const isPicked = index === picked;
          const state = !answered ? 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50'
            : isAnswer ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
            : isPicked ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-slate-100 bg-white text-slate-400';
          return <button key={index} onClick={() => choose(index)} disabled={answered} className={`flex w-full items-center gap-3 rounded-xl border p-3.5 text-left text-sm font-medium transition md:p-4 ${state}`}>
            <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-xs font-bold ${answered && isAnswer ? 'bg-emerald-600 text-white' : answered && isPicked ? 'bg-rose-500 text-white' : 'bg-slate-100 text-slate-500'}`}>{index + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">{option.text}</span>
              {answered && <span className="mt-0.5 block text-[11px] font-normal"><PairText {...optionPair(option, forward)} /></span>}
            </span>
            {answered && isAnswer && <Check size={17} className="shrink-0" />}
            {answered && isPicked && !isAnswer && <X size={17} className="shrink-0" />}
          </button>;
        })}
      </div>
      {answered && <div role="status" className={`mt-5 rounded-xl p-4 text-sm ${correct ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
        <div className="font-bold">{correct ? '정답이에요!' : '오답이에요.'}</div>
        <div className="mt-1"><PairText word={question.word} paraphrase={question.paraphrase} meaning={question.meaning} strong /></div>
      </div>}
      <div className="mt-5 flex items-center justify-between gap-3">
        <span className="text-[11px] text-slate-400">키보드: 1~{question.options.length} 선택 · Enter 다음</span>
        <button ref={nextRef} onClick={next} disabled={!answered} className={btn.primary}>{run.index + 1 === total ? '결과 보기' : '다음 문제'} <ChevronRight size={15} /></button>
      </div>
    </Card>
  </div>;
}

export function ParaphraseResultPanel({ run, onRetry, onNew, onClose, starting }: { run: ParaphraseRun; onRetry: (ids: string[]) => void; onNew: () => void; onClose: () => void; starting: boolean }) {
  const answered = run.questions.filter((_, index) => run.picks[index] !== null);
  const wrong = run.questions.filter((question, index) => run.picks[index] !== null && run.picks[index] !== question.answerIndex);
  const correctCount = answered.length - wrong.length;
  const percent = answered.length ? Math.round((correctCount / answered.length) * 100) : 0;

  return <div className="mx-auto max-w-[720px] space-y-4">
    <Card className="text-center">
      <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-indigo-50 text-indigo-600"><Trophy size={26} /></div>
      <div className="text-[11px] font-bold uppercase tracking-widest text-indigo-500">{MODE_LABEL[run.mode]} 완료 · {run.scopeName}</div>
      <div className="mx-auto my-5 flex max-w-sm items-center justify-center gap-10 rounded-2xl bg-[#f8f9fd] p-5">
        <div><div className="text-3xl font-extrabold text-indigo-600">{percent}%</div><div className="mt-1 text-[11px] text-slate-400">정답률</div></div>
        <div className="h-10 w-px bg-slate-200" />
        <div><div className="text-3xl font-extrabold">{correctCount}/{answered.length}</div><div className="mt-1 text-[11px] text-slate-400">맞힌 문제</div></div>
      </div>
      {answered.length < run.questions.length && <p className="mb-4 text-xs text-slate-400">{run.questions.length - answered.length}문제는 풀지 않고 끝냈어요.</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <button onClick={() => onRetry(wrong.map(question => question.pairId))} disabled={!wrong.length || starting} className={btn.secondary}><RotateCcw size={15} /> 틀린 쌍만 다시 풀기</button>
        <button onClick={onNew} disabled={starting} className={btn.primary}><Play size={15} /> 새 회차 시작</button>
        <button onClick={onClose} className={btn.ghost}>닫기</button>
      </div>
    </Card>
    <Card>
      <h3 className="mb-3 text-sm font-bold">틀린 쌍 <span className="text-rose-600">{wrong.length}</span>개</h3>
      {!wrong.length ? <p className="py-4 text-center text-xs text-slate-400">{answered.length ? '모두 맞혔어요. 완벽해요!' : '푼 문제가 없어요.'}</p> :
        <ul className="divide-y divide-slate-100">
          {wrong.map(question => <li key={question.pairId} className="py-3 text-sm text-slate-700">
            <PairText word={question.word} paraphrase={question.paraphrase} meaning={question.meaning} strong />
          </li>)}
        </ul>}
    </Card>
  </div>;
}
