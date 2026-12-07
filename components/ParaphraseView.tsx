'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, ArrowRightLeft, CalendarClock, Check, ChevronDown, Download, Folder as FolderIcon, Library, LoaderCircle, Pencil, Play, Search, Trash2, X } from 'lucide-react';
import { download } from '@/lib/download';
import { useToday } from '@/lib/hooks';
import { DRAFT_PROBLEM_MESSAGE, MIN_PAIRS_FOR_QUIZ, buildParaphraseQuestions, synonymGroups } from '@/lib/paraphrase';
import { paraphraseCsvFileName, paraphrasesToCsv } from '@/lib/paraphrase-csv';
import { pickWords, shuffle } from '@/lib/quiz';
import { isDue, todayStr, wrongRate } from '@/lib/srs';
import { db, type Paraphrase, type ParaphraseSet } from '@/storage/db';
import {
  SET_NAME_MESSAGE, deleteParaphrase, deleteSet, getDueParaphrases, getParaphrases, listSets, paraphraseCsvRows, renameSet, updateParaphrase, type ParaphraseScope
} from '@/storage/paraphrases';
import { createSession } from '@/storage/sessions';
import { getSettings, setSetting, useSettings, type ParaphraseDirection } from '@/storage/settings';
import { useNav } from './nav';
import ParaphraseImport from './ParaphraseImport';
import { ParaphraseQuestionPanel, ParaphraseResultPanel, type ParaphraseRun, type ParaphraseRunMode, type SetParaphraseRun } from './ParaphraseQuiz';
import { Card, Dialog, Heading, Notice, WordStats, btn, inputBase, inputClass } from './ui';

type SortKey = 'added' | 'alpha' | 'wrong';
const PAGE_SIZE = 100;

interface SetStat { count: number; due: number }

/**
 * 패러프레이징: "원래 표현 → 바꿔 쓴 표현" 쌍을 세트별로 저장하고 객관식 퀴즈로 외운다.
 * 쌍은 CSV 파일(세트·원래 표현·바꿔 쓴 표현·뜻)로 가져오거나 텍스트로 넣고, CSV로 내보낼 수 있다.
 * setId: 주소(#/paraphrase/<id>)로 연 세트. null이면 모든 세트
 */
export default function ParaphraseView({ setId, run, setRun }: { setId: string | null; run: ParaphraseRun | null; setRun: SetParaphraseRun }) {
  const { navigate } = useNav();
  const today = useToday();
  const sets = useLiveQuery(listSets, []);
  const pairs = useLiveQuery(() => getParaphrases(), []);
  const selected = sets?.find(set => set.id === setId) ?? null;
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  /** 바로 전 회차의 첫 문제. 새 회차가 같은 쌍으로 시작하지 않게 한다. */
  const lastFirst = useRef<string | null>(null);

  // 지워진 세트 주소로 들어오면 전체로 돌린다. 방금 만든 세트는 목록 갱신이 늦을 수 있어 저장소에서 한 번 더 확인한다.
  useEffect(() => {
    if (!sets || !setId || selected) return;
    let cancelled = false;
    void db.paraphraseSets.get(setId).then(set => { if (!set && !cancelled) navigate('paraphrase'); });
    return () => { cancelled = true; };
  }, [sets, setId, selected, navigate]);
  useEffect(() => { setError(''); }, [setId]);

  const stats = useMemo(() => {
    const map = new Map<string, SetStat>();
    for (const pair of pairs ?? []) {
      const stat = map.get(pair.setId) ?? { count: 0, due: 0 };
      stat.count += 1;
      if (isDue(pair, today)) stat.due += 1;
      map.set(pair.setId, stat);
    }
    return map;
  }, [pairs, today]);
  const scopePairs = useMemo(() => (pairs ?? []).filter(pair => !selected || pair.setId === selected.id), [pairs, selected]);

  /** scope: 이 세트 안에서만 출제한다(null이면 모든 세트). 오답 보기도 같은 세트에서 먼저 고른다. */
  const start = useCallback(async (mode: ParaphraseRunMode, scope: ParaphraseScope, retryIds: string[] = []) => {
    setError('');
    setStarting(true);
    try {
      const settings = await getSettings();
      const day = todayStr();
      const set = scope ? await db.paraphraseSets.get(scope) : undefined;
      if (scope && !set) { setError('세트를 찾을 수 없어요. 다른 세트를 골라 주세요.'); return; }
      const all = await getParaphrases();
      if (all.length < MIN_PAIRS_FOR_QUIZ) { setError(`쌍을 ${MIN_PAIRS_FOR_QUIZ}개 이상 저장해야 퀴즈를 풀 수 있어요.`); return; }
      const inScope = scope ? all.filter(pair => pair.setId === scope) : all;
      if (!inScope.length) { setError('이 세트에는 쌍이 없어요. 쌍을 넣거나 다른 세트를 골라 주세요.'); return; }
      // 문제 순서는 매번 무작위. 복습 예정 → 오답률 높은 → 적게 푼 쌍 순으로 고른다.
      let targets =
        mode === 'review' ? shuffle((await getDueParaphrases(day, scope)).slice(0, settings.questionsPerTest)) :
        mode === 'retry' ? shuffle(all.filter(pair => retryIds.includes(pair.id))) :
        pickWords(inScope, settings.questionsPerTest, day);
      if (targets.length > 1 && targets[0].id === lastFirst.current) targets = [...targets.slice(1), targets[0]];
      lastFirst.current = targets[0]?.id ?? null;
      if (!targets.length) { setError(mode === 'review' ? (scope ? '이 세트에는 오늘 복습할 쌍이 없어요.' : '오늘 복습할 쌍이 없어요.') : '출제할 쌍이 없어요.'); return; }
      const questions = buildParaphraseQuestions(targets, {
        candidates: inScope,
        fallback: all,
        direction: settings.paraphraseDirection,
        distractorCount: settings.choices,
        // 세트를 넘나들어 이어진 표현(submit → hand in, hand in → turn in)도 보기에서 빼도록 모든 쌍으로 묶는다.
        groups: synonymGroups(all)
      });
      const session = await createSession('paraphrase');
      setRun({ sessionId: session.id, mode, scope, scopeName: set?.name ?? '모든 세트', questions, index: 0, picks: questions.map(() => null), finished: false });
    } catch (cause) {
      console.error(cause);
      setError('퀴즈를 시작하지 못했어요. 다시 시도해 주세요.');
    } finally {
      setStarting(false);
    }
  }, [setRun]);

  const heading = <Heading icon={<ArrowRightLeft size={19} />} title="패러프레이징"
    subtitle="토익에서 같은 뜻으로 바꿔 쓰는 표현 쌍을 객관식 퀴즈로 외워요." />;
  const errorNotice = error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>;

  if (run) {
    return <>
      {heading}
      {errorNotice}
      {run.finished
        ? <ParaphraseResultPanel run={run} starting={starting} onRetry={ids => start('retry', run.scope, ids)} onNew={() => start('normal', run.scope)} onClose={() => setRun(null)} />
        : <ParaphraseQuestionPanel run={run} setRun={setRun} onError={setError} />}
    </>;
  }

  return <>
    {heading}
    {errorNotice}
    <SetStrip sets={sets} stats={stats} total={pairs?.length ?? 0} selectedId={selected?.id ?? null} onSelect={id => navigate('paraphrase', id)} />
    <SetHeader set={selected} pairs={pairs === undefined ? undefined : scopePairs} totalPairs={pairs?.length ?? 0} due={selected ? stats.get(selected.id)?.due ?? 0 : [...stats.values()].reduce((sum, stat) => sum + stat.due, 0)}
      starting={starting} onStart={mode => start(mode, selected?.id ?? null)} />
    <ParaphraseImport sets={sets ?? []} currentSetId={selected?.id ?? null} empty={pairs?.length === 0} onSaved={set => navigate('paraphrase', set?.id ?? null)} />
    <PairList pairs={pairs === undefined ? undefined : scopePairs} sets={sets ?? []} selected={selected} today={today} />
  </>;
}

/* ───────── 세트 고르기 ───────── */

function SetStrip({ sets, stats, total, selectedId, onSelect }: {
  sets: ParaphraseSet[] | undefined; stats: Map<string, SetStat>; total: number; selectedId: string | null; onSelect: (id: string | null) => void;
}) {
  const pill = (active: boolean) => `inline-flex max-w-full items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${active ? 'border-indigo-300 bg-indigo-50 text-indigo-700 shadow-sm' : 'border-[#eaecf2] bg-white text-slate-600 hover:border-indigo-200 hover:bg-indigo-50/30'}`;
  return <nav aria-label="패러프레이징 세트" className="flex flex-wrap gap-2">
    <button onClick={() => onSelect(null)} aria-pressed={selectedId === null} className={pill(selectedId === null)}>
      <Library size={14} /> 전체 <span className="font-semibold text-slate-400">{total}</span>
    </button>
    {sets?.map(set => {
      const stat = stats.get(set.id);
      return <button key={set.id} onClick={() => onSelect(set.id)} aria-pressed={selectedId === set.id} title={set.name} className={pill(selectedId === set.id)}>
        <FolderIcon size={14} className="shrink-0" /><span className="max-w-[180px] truncate">{set.name}</span>
        <span className="font-semibold text-slate-400">{stat?.count ?? 0}</span>
        {!!stat?.due && <span className="rounded-md bg-indigo-600 px-1.5 py-0.5 text-[10px] text-white">복습 {stat.due}</span>}
      </button>;
    })}
  </nav>;
}

function SetHeader({ set, pairs, totalPairs, due, starting, onStart }: {
  set: ParaphraseSet | null; pairs: Paraphrase[] | undefined; totalPairs: number; due: number; starting: boolean; onStart: (mode: ParaphraseRunMode) => void;
}) {
  const settings = useSettings();
  const { navigate } = useNav();
  const [renaming, setRenaming] = useState(false);
  const count = pairs?.length ?? 0;
  const enough = totalPairs >= MIN_PAIRS_FOR_QUIZ && count > 0;
  const directions: [ParaphraseDirection, string][] = [['forward', '원래 → 바꿔 쓴 표현'], ['backward', '바꿔 쓴 → 원래 표현'], ['mixed', '섞기']];

  const remove = async () => {
    if (!set) return;
    const warning = count
      ? `'${set.name}' 세트를 삭제할까요?\n안의 쌍 ${count}개와 학습 기록도 함께 삭제돼요.`
      : `'${set.name}' 세트를 삭제할까요?`;
    if (!window.confirm(warning)) return;
    await deleteSet(set.id);
    navigate('paraphrase');
  };

  return <Card className="mt-5">
    <div className="flex flex-wrap items-center gap-2">
      <div className="mr-auto min-w-0">
        <div className="text-[11px] font-semibold text-slate-400">{set ? '세트' : '모든 세트'}</div>
        <h2 className="flex items-center gap-1 truncate text-lg font-extrabold">{set?.name ?? '전체 쌍'}
          {set && <button onClick={() => setRenaming(true)} className={btn.ghost} aria-label="세트 이름 바꾸기" title="이름 바꾸기"><Pencil size={13} /></button>}
        </h2>
        <p className="text-xs text-slate-500">{count}쌍{due ? ` · 오늘 복습 ${due}쌍` : ''}</p>
      </div>
      <button onClick={() => onStart('normal')} disabled={!enough || starting} className={btn.primary}>{starting ? <LoaderCircle size={15} className="animate-spin" /> : <Play size={15} />} 퀴즈 시작</button>
      {due > 0 && <button onClick={() => onStart('review')} disabled={!enough || starting} className={btn.secondary}><CalendarClock size={15} /> 오늘 복습 {due}쌍</button>}
      {set && <button onClick={remove} className={btn.danger} aria-label="세트 삭제" title="세트 삭제"><Trash2 size={14} /> 삭제</button>}
    </div>
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-4">
      <div role="radiogroup" aria-label="출제 방향" className="flex flex-wrap gap-1.5">
        {directions.map(([value, label]) => <button key={value} role="radio" aria-checked={settings?.paraphraseDirection === value} onClick={() => setSetting('paraphraseDirection', value)}
          className={`rounded-lg px-3 py-2 text-xs font-semibold ${settings?.paraphraseDirection === value ? 'bg-indigo-600 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'}`}>{label}</button>)}
      </div>
      {settings && <p className="text-[11px] text-slate-400">
        한 회차 {Math.min(settings.questionsPerTest, count)}문제 · 보기 {settings.choices + 1}개 · <button onClick={() => navigate('settings')} className="font-semibold text-indigo-600 underline-offset-2 hover:underline">설정</button>에서 바꿀 수 있어요(단어 테스트와 같이 써요)
      </p>}
    </div>
    {pairs !== undefined && !enough && <div className="mt-4"><Notice tone="warn">{totalPairs < MIN_PAIRS_FOR_QUIZ
      ? `쌍을 ${MIN_PAIRS_FOR_QUIZ}개 이상 저장하면 퀴즈를 풀 수 있어요. (지금 ${totalPairs}개) 아래 '쌍 추가하기'에서 CSV 파일이나 텍스트로 넣어 보세요.`
      : '이 세트에는 쌍이 없어요. 아래에서 추가하거나 다른 세트를 골라 주세요.'}</Notice></div>}
    {renaming && set && <SetNameDialog set={set} onClose={() => setRenaming(false)} />}
  </Card>;
}

function SetNameDialog({ set, onClose }: { set: ParaphraseSet; onClose: () => void }) {
  const [name, setName] = useState(set.name);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await renameSet(set.id, name);
      if (result === 'ok') onClose();
      else setError(result === 'missing' ? '세트를 찾을 수 없어요.' : SET_NAME_MESSAGE[result]);
    } finally {
      setBusy(false);
    }
  };
  return <Dialog title="세트 이름 바꾸기" icon={<Pencil size={17} className="text-indigo-600" />} onClose={onClose} width={400}>
    <form onSubmit={submit}>
      <input value={name} onChange={event => { setName(event.target.value); setError(''); }} data-autofocus aria-label="세트 이름" className={inputClass} />
      {error && <p role="alert" className="mt-2 text-xs font-medium text-rose-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btn.ghost}>취소</button>
        <button type="submit" disabled={busy} className={btn.primary}>{busy && <LoaderCircle size={14} className="animate-spin" />}바꾸기</button>
      </div>
    </form>
  </Dialog>;
}

/* ───────── 쌍 목록 ───────── */

function PairList({ pairs, sets, selected, today }: { pairs: Paraphrase[] | undefined; sets: ParaphraseSet[]; selected: ParaphraseSet | null; today: string }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('added');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const setNames = useMemo(() => new Map(sets.map(set => [set.id, set.name])), [sets]);
  useEffect(() => { setExported(null); }, [selected?.id]);

  /** 보고 있는 범위(세트 하나 또는 전체)의 쌍을 CSV로 내려받는다. 학습 기록은 넣지 않는다. */
  const exportCsv = async () => {
    setExporting(true);
    try {
      const rows = await paraphraseCsvRows(selected?.id ?? null);
      const fileName = paraphraseCsvFileName(selected);
      download(paraphrasesToCsv(rows), fileName, 'text/csv;charset=utf-8');
      setExported({ tone: 'success', text: `${fileName} 파일로 ${rows.length}쌍을 내보냈어요.` });
    } catch (error) {
      console.error(error);
      setExported({ tone: 'error', text: 'CSV를 만들지 못했어요. 다시 시도해 주세요.' });
    } finally {
      setExporting(false);
    }
  };

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = (pairs ?? []).filter(pair => !needle || [pair.word, pair.paraphrase, pair.meaning].some(text => text.toLowerCase().includes(needle)));
    const sorters: Record<SortKey, (a: Paraphrase, b: Paraphrase) => number> = {
      added: (a, b) => a.createdAt - b.createdAt,
      alpha: (a, b) => a.word.localeCompare(b.word, 'en', { sensitivity: 'base' }),
      wrong: (a, b) => b.wrongCount - a.wrongCount || wrongRate(b) - wrongRate(a) || a.createdAt - b.createdAt
    };
    return list.sort(sorters[sort]);
  }, [pairs, query, sort]);
  const page = visible.slice(0, limit);

  return <Card className="mt-5">
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <h2 className="mr-auto text-sm font-bold">저장된 쌍 <span className="text-indigo-600">{pairs?.length ?? 0}</span>개{selected && <span className="ml-1.5 text-xs font-semibold text-slate-400">· {selected.name}</span>}</h2>
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={query} onChange={event => { setQuery(event.target.value); setLimit(PAGE_SIZE); }} placeholder="표현·뜻 검색" aria-label="쌍 검색" className="w-[170px] rounded-lg border border-slate-200 bg-[#fbfcfe] py-2 pl-8 pr-3 text-xs outline-none focus:border-indigo-300" />
      </div>
      <select value={sort} onChange={event => setSort(event.target.value as SortKey)} aria-label="정렬" className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600">
        <option value="added">추가한 순</option>
        <option value="alpha">알파벳순</option>
        <option value="wrong">오답 많은 순</option>
      </select>
      <button onClick={exportCsv} disabled={!pairs?.length || exporting} title={selected ? `'${selected.name}' 세트의 쌍을 CSV로 내려받아요` : '모든 세트의 쌍을 CSV로 내려받아요'}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
        {exporting ? <LoaderCircle size={14} className="animate-spin" /> : <Download size={14} />} CSV 내보내기
      </button>
    </div>
    {exported && <div className="mb-4"><Notice tone={exported.tone}>{exported.text}</Notice></div>}
    {!pairs ? <p className="py-10 text-center text-xs text-slate-400">불러오는 중…</p> :
      !visible.length ? <p className="py-10 text-center text-xs text-slate-400">{pairs.length ? '조건에 맞는 쌍이 없어요.' : selected ? '이 세트는 비어 있어요. 위 \'쌍 추가하기\'에서 넣어 보세요.' : '아직 저장한 쌍이 없어요. 위 \'쌍 추가하기\'에서 CSV 파일을 가져오거나 텍스트로 넣어 보세요.'}</p> :
      <ul className="divide-y divide-slate-100">
        {page.map(pair => <PairRow key={pair.id} pair={pair} due={isDue(pair, today)} setName={selected ? null : setNames.get(pair.setId) ?? null} />)}
      </ul>}
    {visible.length > limit && <button onClick={() => setLimit(limit + PAGE_SIZE)} className={`${btn.ghost} mx-auto mt-3 flex`}><ChevronDown size={14} /> 더 보기 ({visible.length - limit}개 남음)</button>}
    <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] leading-relaxed text-slate-400">패러프레이징 쌍은 단어 백업(CSV·PDF)에 들어가지 않아요. &apos;CSV 내보내기&apos;로 따로 저장해 두면 &apos;쌍 추가하기 → CSV 파일로 가져오기&apos;로 다시 넣을 수 있어요(쌍과 세트만, 학습 기록은 빼고).</p>
  </Card>;
}

function PairRow({ pair, due, setName }: { pair: Paraphrase; due: boolean; setName: string | null }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ word: pair.word, paraphrase: pair.paraphrase, meaning: pair.meaning });
  const [error, setError] = useState('');

  const startEdit = () => { setDraft({ word: pair.word, paraphrase: pair.paraphrase, meaning: pair.meaning }); setError(''); setEditing(true); };
  const save = async () => {
    const result = await updateParaphrase(pair.id, draft);
    if (result === 'ok') { setEditing(false); return; }
    setError(result === 'duplicate' ? '이미 있는 쌍이에요.' : result === 'missing' ? '삭제된 쌍이에요.' : DRAFT_PROBLEM_MESSAGE[result]);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter') void save();
    if (event.key === 'Escape') setEditing(false);
  };
  const remove = async () => {
    if (window.confirm(`'${pair.word} → ${pair.paraphrase}'을(를) 삭제할까요? 학습 기록도 함께 삭제돼요.`)) await deleteParaphrase(pair.id);
  };

  if (editing) {
    return <li className="py-3">
      <div className="flex flex-wrap items-center gap-2">
        <input value={draft.word} onChange={event => setDraft({ ...draft, word: event.target.value })} onKeyDown={onKey} aria-label="원래 표현 수정" autoFocus spellCheck={false} className={`${inputBase} w-[150px] py-2`} />
        <ArrowRight size={14} className="text-indigo-400" aria-hidden />
        <input value={draft.paraphrase} onChange={event => setDraft({ ...draft, paraphrase: event.target.value })} onKeyDown={onKey} aria-label="바꿔 쓴 표현 수정" spellCheck={false} className={`${inputBase} w-[150px] py-2`} />
        <input value={draft.meaning} onChange={event => setDraft({ ...draft, meaning: event.target.value })} onKeyDown={onKey} aria-label="뜻 수정" placeholder="뜻 (선택)" className={`${inputBase} min-w-[160px] flex-1 py-2`} />
        <button onClick={save} className={btn.ghost} aria-label="저장"><Check size={15} /> 저장</button>
        <button onClick={() => setEditing(false)} className={btn.ghost} aria-label="취소"><X size={15} /></button>
      </div>
      {error && <p className="mt-1.5 text-[11px] font-medium text-rose-600">{error}</p>}
    </li>;
  }

  return <li className="py-3">
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-[15px] font-bold text-slate-800">{pair.word}</span>
          <ArrowRight size={13} className="shrink-0 self-center text-indigo-400" aria-label="바꿔 쓰면" />
          <span className="text-[15px] font-bold text-indigo-700">{pair.paraphrase}</span>
          {pair.meaning && <span className="text-[13px] text-slate-500">{pair.meaning}</span>}
          {setName && <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 text-[10px] font-semibold text-slate-500"><FolderIcon size={10} />{setName}</span>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <WordStats word={pair} />
          <span className="text-[11px] text-slate-400">{pair.nextReviewAt === null ? '학습 전' : due ? <b className="text-indigo-600">오늘 복습</b> : `다음 복습 ${pair.nextReviewAt.slice(5).replace('-', '/')}`}</span>
        </div>
      </div>
      <div className="flex items-center gap-0.5">
        <button onClick={startEdit} className={btn.ghost} aria-label={`${pair.word} → ${pair.paraphrase} 수정`}><Pencil size={14} /></button>
        <button onClick={remove} className={btn.danger} aria-label={`${pair.word} → ${pair.paraphrase} 삭제`}><Trash2 size={14} /></button>
      </div>
    </div>
  </li>;
}
