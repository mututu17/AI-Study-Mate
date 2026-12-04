'use client';

import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, Check, ChevronDown, ListPlus, LoaderCircle, Pencil, Plus, Search, Settings as SettingsIcon, Sparkles, Trash2, X } from 'lucide-react';
import { useToday } from '@/lib/hooks';
import { isDue, wrongRate } from '@/lib/srs';
import { bulkAdd, type BulkAddResult } from '@/storage/bulk';
import { db, type Word } from '@/storage/db';
import { useSettings } from '@/storage/settings';
import { addWord, deleteWord, updateWord } from '@/storage/words';
import ExamplePanel, { ExampleButton } from './ExamplePanel';
import { useNav } from './nav';
import { Card, Heading, Notice, SoonBadge, WordStats, btn, inputBase, inputClass } from './ui';

type SortKey = 'recent' | 'alpha' | 'wrong';
type SourceFilter = 'all' | 'user' | 'toeic';
const PAGE_SIZE = 100;

export default function WordsView() {
  const words = useLiveQuery(() => db.words.toArray(), []);
  return <>
    <Heading icon={<BookOpen size={19} />} title="단어장" subtitle="단어를 넣는 즉시 이 브라우저에 저장돼요." />
    <div className="grid gap-5 lg:grid-cols-2">
      <AddWordForm />
      <BulkAdd />
    </div>
    <WordList words={words} />
  </>;
}

function AddWordForm() {
  const [word, setWord] = useState('');
  const [meaning, setMeaning] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const wordRef = useRef<HTMLInputElement>(null);
  const meaningRef = useRef<HTMLInputElement>(null);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!word.trim()) { wordRef.current?.focus(); return; }
    if (!meaning.trim()) { meaningRef.current?.focus(); return; }
    const result = await addWord(word, meaning);
    if (result.ok) {
      setMessage({ tone: 'success', text: `'${result.word.word}' 저장했어요.` });
      setWord(''); setMeaning('');
      wordRef.current?.focus();
    } else {
      setMessage({ tone: 'error', text: result.reason === 'duplicate' ? `'${word.trim()}'은(는) 이미 있는 단어예요.` : '단어와 뜻을 모두 입력해 주세요.' });
    }
  };

  return <Card>
    <h2 className="mb-1 flex items-center gap-2 text-sm font-bold"><Plus size={16} className="text-indigo-600" /> 단어 추가</h2>
    <p className="mb-4 text-[11px] text-slate-400">Enter를 누르면 바로 저장돼요.</p>
    <form onSubmit={submit} className="space-y-2.5">
      <input ref={wordRef} value={word} onChange={event => setWord(event.target.value)} placeholder="영어 단어 (예: allocate)" aria-label="영어 단어" autoComplete="off" spellCheck={false} className={inputClass} />
      <input ref={meaningRef} value={meaning} onChange={event => setMeaning(event.target.value)} placeholder="뜻 (예: 할당하다, 배분하다)" aria-label="뜻" autoComplete="off" className={inputClass} />
      <button type="submit" className={`${btn.primary} w-full`}><Plus size={15} /> 저장</button>
    </form>
    {message && <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div>}
  </Card>;
}

const lineList = (lines: number[]) => `줄 ${lines.slice(0, 10).join(', ')}${lines.length > 10 ? ' …' : ''}`;

/** 일괄 입력 결과 안내 문구 */
function describeBulkResult(result: BulkAddResult): { tone: 'success' | 'error' | 'warn'; text: string } {
  const parts: string[] = [];
  const remainingLines = result.remaining ? result.remaining.split('\n').length : 0;
  if (result.added) parts.push(`${result.added}개 추가했어요.`);
  else if (!result.invalidLines.length && !result.error) parts.push('새로 추가한 단어가 없어요.');
  if (result.aiAdded.length) parts.push(`그중 ${result.aiAdded.length}개는 Gemini가 정리했어요. 뜻이 맞는지 확인해 보세요.`);
  if (result.skipped) parts.push(`이미 있는 단어 ${result.skipped}개 건너뜀.`);
  if (result.aiEnabled && result.aiLines && !result.aiFound && !result.error) parts.push(`Gemini도 ${result.aiLines}줄에서 영어 단어를 찾지 못했어요.`);
  if (result.dropped) parts.push(`입력에 없거나 뜻이 비어 있는 ${result.dropped}개는 Gemini 결과에서 뺐어요.`);
  if (result.invalidLines.length) {
    parts.push(result.added || result.skipped
      ? `형식 오류 ${result.invalidLines.length}줄 건너뜀 (${lineList(result.invalidLines)}) — 입력칸에 남겨 뒀어요.`
      : `형식을 알아볼 수 없어요 (${lineList(result.invalidLines)}).`);
    parts.push('설정에 Gemini API 키를 넣으면 형식이 달라도 AI가 정리해 줘요.');
  }
  if (result.error) parts.push(`Gemini 정리 실패: ${result.error.message} 정리하지 못한 ${remainingLines}줄은 입력칸에 남겨 뒀어요.`);
  const nothingSaved = !result.added && !result.skipped;
  const tone = result.error || nothingSaved ? (result.added ? 'warn' : 'error')
    : result.skipped || result.invalidLines.length || result.dropped ? 'warn' : 'success';
  return { tone, text: parts.join(' ') };
}

function BulkAdd() {
  const settings = useSettings();
  const { navigate } = useNav();
  const aiEnabled = !!settings?.geminiApiKey.trim();
  const [text, setText] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'warn'; text: string } | null>(null);
  const [result, setResult] = useState<BulkAddResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const submit = async () => {
    if (!text.trim()) { setResult(null); setMessage({ tone: 'error', text: '추가할 단어를 붙여넣어 주세요.' }); return; }
    setSaving(true);
    setMessage(null);
    setResult(null);
    try {
      const outcome = await bulkAdd(text, { onProgress: (done, total) => setProgress({ done, total }) });
      setText(outcome.remaining);
      setResult(outcome);
      setMessage(describeBulkResult(outcome));
    } catch {
      setMessage({ tone: 'error', text: '저장하지 못했어요. 다시 시도해 주세요.' });
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  const keyProblem = !!result?.error && ['no-key', 'auth', 'model'].includes(result.error.kind);

  return <Card>
    <h2 className="mb-1 flex items-center gap-2 text-sm font-bold">
      <ListPlus size={16} className="text-indigo-600" /> 일괄 입력
      {aiEnabled && <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-0.5 text-[10px] font-bold text-violet-600"><Sparkles size={11} /> AI 정리</span>}
    </h2>
    <p className="mb-4 text-[11px] leading-relaxed text-slate-400">
      {aiEnabled
        ? '단어만 띄어쓰기로 나열하거나 형식이 제각각이어도 돼요. "단어 - 뜻"처럼 형식이 맞는 줄은 바로 저장하고, 나머지는 Gemini가 뜻을 붙여 정리해요.'
        : <>한 줄에 하나씩 붙여넣으세요. 구분자는 탭, -, :, 쉼표 순으로 인식하고 첫 번째 구분자만 써요. <button type="button" onClick={() => navigate('settings')} className="font-semibold text-indigo-500 underline">설정</button>에 Gemini API 키를 넣으면 단어만 나열해도 AI가 정리해 줘요.</>}
    </p>
    <textarea value={text} onChange={event => setText(event.target.value)} readOnly={saving} aria-label="일괄 입력" spellCheck={false}
      placeholder={aiEnabled ? 'allocate - 할당하다\nrevenue budget invoice deadline\nnegotiate 협상하다, carry out' : 'allocate\t할당하다, 배분하다\nrevenue - 수익\nnegotiate: 협상하다'}
      className={`${inputClass} h-[104px] resize-y font-mono text-[13px] leading-6`} />
    <button onClick={submit} disabled={saving} className={`${btn.secondary} mt-2.5 w-full`}>
      {saving ? <LoaderCircle size={15} className="animate-spin" /> : <ListPlus size={15} />}
      {saving ? (progress ? `Gemini가 정리하는 중… (${progress.done}/${progress.total})` : '저장하는 중…') : '일괄 추가'}
    </button>
    {message && <div className="mt-3"><Notice tone={message.tone}>
      {message.text}
      {keyProblem && <button type="button" onClick={() => navigate('settings')} className="ml-2 inline-flex items-center gap-1 font-bold underline"><SettingsIcon size={12} /> 설정으로 이동</button>}
    </Notice></div>}
    {!!result?.aiAdded.length && <div className="mt-3 rounded-xl border border-violet-100 bg-violet-50/40 px-3.5 py-2.5">
      <div className="mb-1.5 flex items-center gap-1 text-[11px] font-bold text-violet-600"><Sparkles size={12} /> Gemini가 정리한 단어</div>
      <ul className="max-h-40 space-y-0.5 overflow-y-auto text-xs">
        {result.aiAdded.map(item => <li key={item.word}><span className="font-semibold text-slate-700">{item.word}</span> <span className="text-slate-500">{item.meaning}</span></li>)}
      </ul>
      <p className="mt-1.5 text-[10px] text-slate-400">뜻이 다르면 아래 목록에서 연필 아이콘으로 고칠 수 있어요.</p>
    </div>}
  </Card>;
}

function WordList({ words }: { words: Word[] | undefined }) {
  const today = useToday();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('recent');
  const [source, setSource] = useState<SourceFilter>('all');
  const [limit, setLimit] = useState(PAGE_SIZE);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = (words ?? []).filter(word =>
      (source === 'all' || word.source === source) &&
      (!needle || word.wordKey.includes(needle) || word.meaning.toLowerCase().includes(needle)));
    const sorters: Record<SortKey, (a: Word, b: Word) => number> = {
      recent: (a, b) => b.createdAt - a.createdAt,
      alpha: (a, b) => a.wordKey.localeCompare(b.wordKey, 'en'),
      wrong: (a, b) => b.wrongCount - a.wrongCount || wrongRate(b) - wrongRate(a) || a.wordKey.localeCompare(b.wordKey, 'en')
    };
    return list.sort(sorters[sort]);
  }, [words, query, sort, source]);

  const sources: [SourceFilter, string][] = [['all', '전체'], ['user', '내가 추가'], ['toeic', '기본 토익']];

  return <Card className="mt-5">
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <h2 className="mr-auto text-sm font-bold">저장된 단어 <span className="text-indigo-600">{words?.length ?? 0}</span>개</h2>
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={query} onChange={event => { setQuery(event.target.value); setLimit(PAGE_SIZE); }} placeholder="단어·뜻 검색" aria-label="단어 검색" className="w-[170px] rounded-lg border border-slate-200 bg-[#fbfcfe] py-2 pl-8 pr-3 text-xs outline-none focus:border-indigo-300" />
      </div>
      <select value={sort} onChange={event => setSort(event.target.value as SortKey)} aria-label="정렬" className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600">
        <option value="recent">최근 추가순</option>
        <option value="alpha">알파벳순</option>
        <option value="wrong">오답 많은 순</option>
      </select>
    </div>
    <div className="mb-4 flex gap-1.5" role="tablist" aria-label="출처 필터">
      {sources.map(([value, label]) => <button key={value} role="tab" aria-selected={source === value} onClick={() => { setSource(value); setLimit(PAGE_SIZE); }}
        className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${source === value ? 'bg-indigo-600 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'}`}>
        {label}{value === 'toeic' && <span className={`rounded px-1 text-[9px] ${source === value ? 'bg-white/20' : 'bg-slate-200'}`}>준비 중</span>}
      </button>)}
    </div>

    {source === 'toeic' && !visible.length ? <ToeicComingSoon /> :
      !words ? <p className="py-10 text-center text-xs text-slate-400">불러오는 중…</p> :
      !visible.length ? <p className="py-10 text-center text-xs text-slate-400">{words.length ? '조건에 맞는 단어가 없어요.' : '아직 단어가 없어요. 위에서 첫 단어를 추가해 보세요.'}</p> :
      <ul className="divide-y divide-slate-100">
        {visible.slice(0, limit).map(word => <WordRow key={word.id} word={word} due={isDue(word, today)} />)}
      </ul>}
    {visible.length > limit && <button onClick={() => setLimit(limit + PAGE_SIZE)} className={`${btn.ghost} mx-auto mt-3 flex`}><ChevronDown size={14} /> 더 보기 ({visible.length - limit}개 남음)</button>}
  </Card>;
}

function ToeicComingSoon() {
  return <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-5 py-10 text-center">
    <div className="mb-2 flex items-center justify-center gap-2 text-sm font-bold text-slate-600">기본 토익 단어 1,000개 <SoonBadge /></div>
    <p className="text-xs leading-relaxed text-slate-400">로그인·DB 기능과 함께 제공될 예정이에요.<br />그때까지는 직접 추가한 단어로 학습할 수 있어요.</p>
  </div>;
}

function WordRow({ word, due }: { word: Word; due: boolean }) {
  const [editing, setEditing] = useState(false);
  const [showExamples, setShowExamples] = useState(false);
  const [draftWord, setDraftWord] = useState(word.word);
  const [draftMeaning, setDraftMeaning] = useState(word.meaning);
  const [error, setError] = useState('');

  const startEdit = () => { setDraftWord(word.word); setDraftMeaning(word.meaning); setError(''); setEditing(true); };
  const save = async () => {
    const result = await updateWord(word.id, draftWord, draftMeaning);
    if (result === 'ok') { setEditing(false); return; }
    setError(result === 'duplicate' ? '이미 있는 단어예요.' : '단어와 뜻을 모두 입력해 주세요.');
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter') void save();
    if (event.key === 'Escape') setEditing(false);
  };
  const remove = async () => {
    if (window.confirm(`'${word.word}'을(를) 삭제할까요? 학습 기록과 예문도 함께 삭제돼요.`)) await deleteWord(word.id);
  };

  if (editing) {
    return <li className="py-3">
      <div className="flex flex-wrap items-center gap-2">
        <input value={draftWord} onChange={event => setDraftWord(event.target.value)} onKeyDown={onKey} aria-label="단어 수정" autoFocus className={`${inputBase} w-[180px] py-2`} />
        <input value={draftMeaning} onChange={event => setDraftMeaning(event.target.value)} onKeyDown={onKey} aria-label="뜻 수정" className={`${inputBase} min-w-[180px] flex-1 py-2`} />
        <button onClick={save} className={btn.ghost} aria-label="저장"><Check size={15} /> 저장</button>
        <button onClick={() => setEditing(false)} className={btn.ghost} aria-label="취소"><X size={15} /></button>
      </div>
      {error && <p className="mt-1.5 text-[11px] font-medium text-rose-600">{error}</p>}
    </li>;
  }

  return <li className="py-3">
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2.5">
          <span className="text-[15px] font-bold text-slate-800">{word.word}</span>
          <span className="text-[13px] text-slate-600">{word.meaning}</span>
          {word.source === 'toeic' && <span className="rounded bg-sky-50 px-1.5 text-[10px] font-semibold text-sky-600">토익</span>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <WordStats word={word} />
          <span className="text-[11px] text-slate-400">{word.nextReviewAt === null ? '학습 전' : due ? <b className="text-indigo-600">오늘 복습</b> : `다음 복습 ${word.nextReviewAt.slice(5).replace('-', '/')}`}</span>
        </div>
      </div>
      <div className="flex items-center gap-0.5">
        <ExampleButton open={showExamples} onToggle={() => setShowExamples(!showExamples)} />
        <button onClick={startEdit} className={btn.ghost} aria-label={`${word.word} 수정`}><Pencil size={14} /></button>
        <button onClick={remove} className={btn.danger} aria-label={`${word.word} 삭제`}><Trash2 size={14} /></button>
      </div>
    </div>
    {showExamples && <ExamplePanel wordId={word.id} word={word.word} />}
  </li>;
}
