'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, ChevronRight, CalendarClock, Folder as FolderIcon, ListChecks, Play, RotateCcw, Square, Trophy, X } from 'lucide-react';
import { useToday } from '@/lib/hooks';
import { MIN_WORDS_FOR_TEST, buildQuestions, pickWords, shuffle, type Question } from '@/lib/quiz';
import { todayStr } from '@/lib/srs';
import { db } from '@/storage/db';
import { listFolders } from '@/storage/folders';
import { createSession } from '@/storage/sessions';
import { getSettings, setSetting, useSettings, type Direction } from '@/storage/settings';
import { getDueWords, getTestableWords, recordAnswer, type Scope } from '@/storage/words';
import ExamplePanel, { ExampleButton } from './ExamplePanel';
import { useNav, type TestMode } from './nav';
import { Card, Heading, Notice, btn } from './ui';

export type RunMode = TestMode | 'retry';

export interface TestRun {
  sessionId: string;
  mode: RunMode;
  /** 출제 범위 단어장 id (null이면 모든 단어장) */
  scope: Scope;
  scopeName: string;
  questions: Question[];
  index: number;
  picks: (number | null)[];
  finished: boolean;
}

interface Props {
  run: TestRun | null;
  setRun: (update: TestRun | null | ((previous: TestRun | null) => TestRun | null)) => void;
  request: { mode: TestMode; at: number } | null;
}

const MODE_LABEL: Record<RunMode, string> = { normal: '일반 회차', review: '오늘의 복습', retry: '틀린 단어 다시 풀기' };

export default function TestView({ run, setRun, request }: Props) {
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const handledRequest = useRef<number | null>(null);
  /** 바로 전 회차의 첫 문제 단어. 새 회차가 같은 단어로 시작하지 않게 한다. */
  const lastFirst = useRef<string | null>(null);

  /** scope: 이 단어장 안에서만 출제한다(null이면 모든 단어장). */
  const start = useCallback(async (mode: RunMode, scope: Scope, retryIds: string[] = []) => {
    setError('');
    setStarting(true);
    try {
      const settings = await getSettings();
      const today = todayStr();
      const folder = scope ? await db.folders.get(scope) : undefined;
      if (scope && !folder) { setError('단어장을 찾을 수 없어요. 출제 범위를 다시 골라 주세요.'); return; }
      const all = await getTestableWords(settings.useToeicWords);
      if (all.length < MIN_WORDS_FOR_TEST) { setError(`단어를 ${MIN_WORDS_FOR_TEST}개 이상 등록해야 테스트를 시작할 수 있어요.`); return; }
      const inScope = scope ? all.filter(word => word.folderId === scope) : all;
      if (!inScope.length) { setError('이 단어장에는 단어가 없어요. 단어를 넣거나 다른 단어장을 골라 주세요.'); return; }
      // 문제 순서는 매번 무작위(추가한 순서·알파벳순으로 나오지 않음).
      let targets =
        mode === 'review' ? shuffle((await getDueWords(today, settings.useToeicWords, scope)).slice(0, settings.questionsPerTest)) :
        mode === 'retry' ? shuffle(all.filter(word => retryIds.includes(word.id))) :
        pickWords(inScope, settings.questionsPerTest, today);
      if (targets.length > 1 && targets[0].id === lastFirst.current) targets = [...targets.slice(1), targets[0]];
      lastFirst.current = targets[0]?.id ?? null;
      if (!targets.length) { setError(mode === 'review' ? (scope ? '이 단어장에는 오늘 복습할 단어가 없어요.' : '오늘 복습할 단어가 없어요.') : '출제할 단어가 없어요.'); return; }
      // 오답 보기도 같은 단어장에서 고른다. 단어장이 작아 보기가 모자라면 다른 단어장의 단어를 섞는다.
      const distractors = inScope.length > settings.choices ? inScope : all;
      const questions = buildQuestions(targets, distractors, settings.direction, settings.choices);
      const session = await createSession();
      setRun({ sessionId: session.id, mode, scope, scopeName: folder?.name ?? '모든 단어장', questions, index: 0, picks: questions.map(() => null), finished: false });
    } catch (cause) {
      console.error(cause);
      setError('테스트를 시작하지 못했어요. 다시 시도해 주세요.');
    } finally {
      setStarting(false);
    }
  }, [setRun]);

  // 홈·알림의 "지금 복습하기" 등으로 들어오면 바로 회차를 시작한다.
  useEffect(() => {
    if (!request || handledRequest.current === request.at) return;
    handledRequest.current = request.at;
    // 배너·알림의 "지금 복습하기"는 모든 단어장의 복습 단어를 낸다.
    void start(request.mode, null);
  }, [request, start]);

  return <>
    <Heading icon={<ListChecks size={19} />} title="객관식 테스트" subtitle="등록한 단어 안에서 매번 새로 섞어 출제해요. 횟수 제한 없이 반복할 수 있어요." />
    {error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
    {!run ? <StartPanel onStart={start} starting={starting} /> :
      run.finished ? <ResultPanel run={run} onRetry={ids => start('retry', run.scope, ids)} onNew={() => start('normal', run.scope)} onClose={() => setRun(null)} starting={starting} /> :
      <QuestionPanel run={run} setRun={setRun} onError={setError} />}
  </>;
}

function StartPanel({ onStart, starting }: { onStart: (mode: RunMode, scope: Scope) => void; starting: boolean }) {
  const settings = useSettings();
  const today = useToday();
  const { navigate } = useNav();
  const useToeic = settings?.useToeicWords ?? false;
  const folders = useLiveQuery(listFolders, []);
  // 저장된 범위가 지워진 단어장이면 모든 단어장으로 본다.
  const scope: Scope = settings?.testScope && folders?.some(folder => folder.id === settings.testScope) ? settings.testScope : null;
  const totalTestable = useLiveQuery(() => getTestableWords(useToeic).then(words => words.length), [useToeic]);
  const testable = useLiveQuery(() => getTestableWords(useToeic, scope).then(words => words.length), [useToeic, scope]);
  const due = useLiveQuery(() => getDueWords(today, useToeic, scope).then(words => words.length), [today, useToeic, scope], 0);
  const counts = useLiveQuery(async () => {
    const map = new Map<string, number>();
    for (const word of await getTestableWords(useToeic)) map.set(word.folderId, (map.get(word.folderId) ?? 0) + 1);
    return map;
  }, [useToeic]);
  const enough = (totalTestable ?? 0) >= MIN_WORDS_FOR_TEST && (testable ?? 0) > 0;
  const directions: [Direction, string][] = [['en2ko', '영어 → 뜻'], ['ko2en', '뜻 → 영어'], ['mixed', '섞기']];

  return <Card className="mx-auto max-w-[640px]">
    <div className="mb-5">
      <label htmlFor="test-scope" className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-slate-400"><FolderIcon size={13} /> 출제 범위 (단어장)</label>
      <select id="test-scope" value={scope ?? ''} onChange={event => setSetting('testScope', event.target.value || null)} className="w-full rounded-xl border border-slate-200 bg-[#fbfcfe] px-3.5 py-2.5 text-sm font-semibold text-slate-700 outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-50">
        {folders?.map(folder => <option key={folder.id} value={folder.id}>{folder.name} ({counts?.get(folder.id) ?? 0}개)</option>)}
        <option value="">모든 단어장 ({totalTestable ?? 0}개)</option>
      </select>
      <p className="mt-1.5 text-[11px] text-slate-400">고른 단어장 안의 단어만 문제로 나와요.</p>
    </div>
    <div className="grid grid-cols-3 gap-3 text-center">
      <div className="rounded-xl bg-slate-50 p-3"><div className="text-[11px] text-slate-400">출제 대상</div><div className="mt-1 text-lg font-extrabold">{testable ?? '-'}개</div></div>
      <div className="rounded-xl bg-slate-50 p-3"><div className="text-[11px] text-slate-400">회차당 문제</div><div className="mt-1 text-lg font-extrabold">{settings ? Math.min(settings.questionsPerTest, testable ?? 0) : '-'}개</div></div>
      <div className="rounded-xl bg-slate-50 p-3"><div className="text-[11px] text-slate-400">보기 수</div><div className="mt-1 text-lg font-extrabold">{settings ? settings.choices + 1 : '-'}개</div></div>
    </div>
    <div className="mt-5">
      <div className="mb-2 text-[11px] font-semibold text-slate-400">출제 방향</div>
      <div className="flex gap-1.5">
        {directions.map(([value, label]) => <button key={value} onClick={() => setSetting('direction', value)} aria-pressed={settings?.direction === value}
          className={`rounded-lg px-3 py-2 text-xs font-semibold ${settings?.direction === value ? 'bg-indigo-600 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'}`}>{label}</button>)}
      </div>
      <p className="mt-2 text-[11px] text-slate-400">문제 수와 보기 수는 <button onClick={() => navigate('settings')} className="font-semibold text-indigo-600 underline-offset-2 hover:underline">설정</button>에서 바꿀 수 있어요.</p>
    </div>
    {!enough && totalTestable !== undefined && testable !== undefined && <div className="mt-5"><Notice tone="warn">{totalTestable < MIN_WORDS_FOR_TEST
      ? <>단어를 {MIN_WORDS_FOR_TEST}개 이상 등록하면 테스트를 시작할 수 있어요. (지금 {totalTestable}개)</>
      : <>이 단어장에는 단어가 없어요.</>} <button onClick={() => navigate('words', scope)} className="ml-1 font-bold underline">단어 추가하기</button></Notice></div>}
    <div className="mt-6 flex flex-wrap gap-2">
      <button onClick={() => onStart('normal', scope)} disabled={!enough || starting} className={`${btn.primary} flex-1 py-3 text-sm`}><Play size={16} /> 테스트 시작</button>
      {due > 0 && <button onClick={() => onStart('review', scope)} disabled={!enough || starting} className={`${btn.secondary} py-3`}><CalendarClock size={15} /> 오늘 복습 {due}개</button>}
    </div>
  </Card>;
}

function QuestionPanel({ run, setRun, onError }: { run: TestRun; setRun: Props['setRun']; onError: (message: string) => void }) {
  const question = run.questions[run.index];
  const picked = run.picks[run.index];
  const answered = picked !== null;
  const correct = answered && picked === question.answerIndex;
  const total = run.questions.length;
  const progress = Math.round(((run.index + (answered ? 1 : 0)) / total) * 100);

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
    recordAnswer(question.wordId, isCorrect, run.sessionId).catch(cause => {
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

  return <div className="mx-auto max-w-[720px]">
    <div className="mb-3 flex items-center justify-between text-xs">
      <span className="font-semibold text-slate-500">{MODE_LABEL[run.mode]} · {run.scopeName} · <b className="text-slate-800">{run.index + 1}</b> / {total}</span>
      <button onClick={() => setRun(previous => previous && { ...previous, finished: true })} className={btn.ghost}><Square size={13} /> 그만 풀기</button>
    </div>
    <div className="mb-6 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${progress}%` }} /></div>
    <Card>
      <div className="mb-2 text-[11px] font-bold text-indigo-600">{question.direction === 'en2ko' ? '알맞은 뜻을 고르세요' : '알맞은 영어 단어를 고르세요'}</div>
      <h2 className={`mb-6 font-extrabold tracking-tight text-slate-900 ${question.direction === 'en2ko' ? 'text-[30px]' : 'text-[22px] leading-snug'}`}>{question.prompt}</h2>
      <div className="space-y-2.5">
        {question.options.map((option, index) => {
          const isAnswer = index === question.answerIndex;
          const isPicked = index === picked;
          const state = !answered ? 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50'
            : isAnswer ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
            : isPicked ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-slate-100 bg-white text-slate-400';
          return <button key={index} onClick={() => choose(index)} disabled={answered} className={`flex w-full items-center gap-3 rounded-xl border p-3.5 text-left text-sm font-medium transition md:p-4 ${state}`}>
            <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-xs font-bold ${answered && isAnswer ? 'bg-emerald-600 text-white' : answered && isPicked ? 'bg-rose-500 text-white' : 'bg-slate-100 text-slate-500'}`}>{index + 1}</span>
            <span className="flex-1">{option}</span>
            {answered && isAnswer && <Check size={17} />}
            {answered && isPicked && !isAnswer && <X size={17} />}
          </button>;
        })}
      </div>
      {answered && <div className={`mt-5 rounded-xl p-4 text-sm ${correct ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
        <div className="font-bold">{correct ? '정답이에요!' : '오답이에요.'}</div>
        {!correct && <div className="mt-1"><b>{question.word}</b> — {question.meaning}</div>}
      </div>}
      <div className="mt-5 flex items-center justify-between gap-3">
        <span className="text-[11px] text-slate-400">키보드: 1~{question.options.length} 선택 · Enter 다음</span>
        <button ref={nextRef} onClick={next} disabled={!answered} className={btn.primary}>{run.index + 1 === total ? '결과 보기' : '다음 문제'} <ChevronRight size={15} /></button>
      </div>
    </Card>
  </div>;
}

function ResultPanel({ run, onRetry, onNew, onClose, starting }: { run: TestRun; onRetry: (ids: string[]) => void; onNew: () => void; onClose: () => void; starting: boolean }) {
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
        <button onClick={() => onRetry(wrong.map(question => question.wordId))} disabled={!wrong.length || starting} className={btn.secondary}><RotateCcw size={15} /> 틀린 단어만 다시 풀기</button>
        <button onClick={onNew} disabled={starting} className={btn.primary}><Play size={15} /> 새 회차 시작</button>
        <button onClick={onClose} className={btn.ghost}>닫기</button>
      </div>
    </Card>
    <Card>
      <h3 className="mb-3 text-sm font-bold">틀린 단어 <span className="text-rose-600">{wrong.length}</span>개</h3>
      {!wrong.length ? <p className="py-4 text-center text-xs text-slate-400">{answered.length ? '모두 맞혔어요. 완벽해요!' : '푼 문제가 없어요.'}</p> :
        <ul className="divide-y divide-slate-100">
          {wrong.map(question => <WrongWord key={question.wordId} question={question} />)}
        </ul>}
    </Card>
  </div>;
}

function WrongWord({ question }: { question: Question }) {
  const [open, setOpen] = useState(false);
  return <li className="py-3">
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-0 flex-1"><span className="font-bold text-slate-800">{question.word}</span> <span className="text-sm text-slate-600">— {question.meaning}</span></div>
      <ExampleButton open={open} onToggle={() => setOpen(!open)} />
    </div>
    {open && <ExamplePanel wordId={question.wordId} word={question.word} />}
  </li>;
}
