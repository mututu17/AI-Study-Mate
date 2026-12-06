'use client';

import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Folder as FolderIcon, FolderInput, FolderPlus, Layers, Library, ListChecks, ListPlus, LoaderCircle, Pencil, Plus, Search, Settings as SettingsIcon, Sparkles, Trash2, X } from 'lucide-react';
import { useToday } from '@/lib/hooks';
import { isDue, wrongRate } from '@/lib/srs';
import { bulkAdd, type BulkAddResult } from '@/storage/bulk';
import { db, type Folder, type Word } from '@/storage/db';
import { FolderError, deleteFolder, listFolders, moveWords, type FolderTarget } from '@/storage/folders';
import { setSetting, useSettings } from '@/storage/settings';
import { addWord, deleteWord, updateWord } from '@/storage/words';
import ExamplePanel, { ExampleButton } from './ExamplePanel';
import { FolderNameDialog, FolderPickerDialog, NEW_FOLDER, checkNewFolderName } from './FolderDialogs';
import { useNav } from './nav';
import { useScrollStrip } from './useScrollStrip';
import { Card, Heading, Notice, SoonBadge, WordStats, btn, inputBase, inputClass } from './ui';

type SortKey = 'recent' | 'alpha' | 'wrong';
type Tone = 'success' | 'error' | 'warn';
const PAGE_SIZE = 100;
/** 단어 행을 끌어 단어장 카드에 놓을 때 쓰는 데이터 형식 */
const WORD_DRAG_TYPE = 'application/x-vocab-word-ids';
/** 단어장이 하나도 없을 때 개별 추가 칸에 미리 채우는 이름 */
const FIRST_FOLDER_NAME = '첫 단어장';

interface FolderStat { count: number; due: number }

function folderStats(words: Word[], today: string): Map<string, FolderStat> {
  const stats = new Map<string, FolderStat>();
  for (const word of words) {
    const stat = stats.get(word.folderId) ?? { count: 0, due: 0 };
    stat.count += 1;
    if (isDue(word, today)) stat.due += 1;
    stats.set(word.folderId, stat);
  }
  return stats;
}

/** folderId: 주소(#/words/<id>)로 연 단어장. null이면 모든 단어장 */
export default function WordsView({ folderId }: { folderId: string | null }) {
  const { navigate } = useNav();
  const today = useToday();
  const folders = useLiveQuery(listFolders, []);
  const words = useLiveQuery(() => db.words.toArray(), []);
  const selected = folders?.find(folder => folder.id === folderId) ?? null;
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);

  // 지워진 단어장 주소로 들어오면 전체로 돌린다. 방금 만든 단어장은 목록 갱신이 늦을 수 있어 저장소에서 한 번 더 확인한다.
  useEffect(() => {
    if (!folders || !folderId || selected) return;
    let cancelled = false;
    void db.folders.get(folderId).then(folder => { if (!folder && !cancelled) navigate('words'); });
    return () => { cancelled = true; };
  }, [folders, folderId, selected, navigate]);
  // 단어장을 바꾸면 선택과 안내를 비운다.
  useEffect(() => { setChecked(new Set()); setNotice(null); }, [folderId]);

  const stats = useMemo(() => folderStats(words ?? [], today), [words, today]);
  const counts = useMemo(() => new Map([...stats].map(([id, stat]) => [id, stat.count])), [stats]);
  const scopeWords = useMemo(() => (words ?? []).filter(word => !selected || word.folderId === selected.id), [words, selected]);
  const scopeDue = useMemo(() => scopeWords.filter(word => isDue(word, today)).length, [scopeWords, today]);

  const move = async (ids: string[], target: FolderTarget) => {
    try {
      const { moved, folder } = await moveWords(ids, target);
      setChecked(new Set());
      setNotice({ tone: 'success', text: moved ? `${moved}개를 '${folder.name}' 단어장으로 옮겼어요.` : `이미 '${folder.name}' 단어장에 있는 단어예요.` });
    } catch (error) {
      setNotice({ tone: 'error', text: error instanceof FolderError ? error.message : '단어를 옮기지 못했어요. 다시 시도해 주세요.' });
    }
  };
  // 단어를 끄는 동안에는 화면 아래에 단어장 막대를 띄운다(목록이 길어 위의 카드가 안 보일 때도 놓을 수 있게).
  const [dragging, setDragging] = useState(false);
  const drop = { onDropWords: (ids: string[], folder: Folder) => { void move(ids, { folderId: folder.id }); }, onDropDone: () => setDragging(false) };

  return <>
    <Heading icon={<BookOpen size={19} />} title="단어장" subtitle="단어장(폴더)을 만들어 단어를 나눠 담고, 단어장마다 암기하거나 테스트할 수 있어요." />
    <FolderGrid folders={folders} stats={stats} total={words?.length ?? 0} selectedId={selected?.id ?? null}
      onSelect={id => navigate('words', id)} {...drop} />
    <FolderHeader folder={selected} count={scopeWords.length} due={scopeDue} />
    <div className="mt-5 grid gap-5 lg:grid-cols-2">
      <AddWordForm folders={folders ?? []} currentFolderId={selected?.id ?? null} />
      <BulkAdd folders={folders ?? []} counts={counts} />
    </div>
    <WordList words={words === undefined ? undefined : scopeWords} folders={folders ?? []} counts={counts} selected={selected}
      checked={checked} setChecked={setChecked} notice={notice} onMove={move} onDragChange={setDragging} />
    {dragging && <DropDock folders={(folders ?? []).filter(folder => folder.id !== selected?.id)} {...drop} />}
  </>;
}

/* ───────── 끌어 놓기 ───────── */

/** 단어 행을 놓을 수 있는 단어장 자리(카드·아래 막대)에 붙이는 이벤트. over: 지금 위에 있는 단어장 id */
function useWordDrop(onDropWords: (ids: string[], folder: Folder) => void, onDropDone: () => void) {
  const [over, setOver] = useState<string | null>(null);
  const propsFor = (folder: Folder) => ({
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(WORD_DRAG_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      setOver(folder.id);
    },
    onDragLeave: () => setOver(current => (current === folder.id ? null : current)),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setOver(null);
      onDropDone();
      try {
        const ids = JSON.parse(event.dataTransfer.getData(WORD_DRAG_TYPE));
        if (Array.isArray(ids) && ids.length) onDropWords(ids.map(String), folder);
      } catch { /* 이 앱에서 끈 단어가 아니면 무시 */ }
    }
  });
  return { over, propsFor };
}

function DropDock({ folders, onDropWords, onDropDone }: { folders: Folder[]; onDropWords: (ids: string[], folder: Folder) => void; onDropDone: () => void }) {
  const { over, propsFor } = useWordDrop(onDropWords, onDropDone);
  return <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
    <div role="region" aria-label="단어를 놓을 단어장" className="pointer-events-auto max-w-full rounded-2xl border border-indigo-200 bg-white/95 p-2.5 shadow-[0_12px_40px_rgba(35,42,80,.18)] backdrop-blur">
      <div className="mb-1.5 px-1 text-[11px] font-bold text-indigo-600">여기 단어장에 놓으면 옮겨져요</div>
      <div className="flex max-w-[min(720px,calc(100vw-3.5rem))] gap-1.5 overflow-x-auto">
        {folders.length ? folders.map(folder => <div key={folder.id} {...propsFor(folder)} data-folder-drop={folder.name}
          className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${over === folder.id ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-600'}`}>
          <FolderIcon size={13} />{folder.name}
        </div>) : <span className="px-1 text-xs text-slate-400">옮길 다른 단어장이 없어요.</span>}
      </div>
    </div>
  </div>;
}

/* ───────── 단어장 카드 ───────── */

function FolderGrid({ folders, stats, total, selectedId, onSelect, onDropWords, onDropDone }: {
  folders: Folder[] | undefined;
  stats: Map<string, FolderStat>;
  total: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onDropWords: (ids: string[], folder: Folder) => void;
  onDropDone: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const { over, propsFor } = useWordDrop(onDropWords, onDropDone);
  const totalDue = [...stats.values()].reduce((sum, stat) => sum + stat.due, 0);
  // 단어장이 많아도 한 줄 높이로 고정하고 가로로 넘겨 고른다(스크롤바는 숨기고 양 끝 흐림·화살표로 안내).
  const strip = useScrollStrip<HTMLDivElement>();
  const { edges, page, reveal, onScroll } = strip;
  useEffect(onScroll, [folders?.length, onScroll]);
  // 고른 단어장(새로 만든 단어장 포함)이 화면 밖이거나 흐린 끝에 걸치면 보이도록 넘긴다.
  useEffect(() => {
    reveal(strip.ref.current?.querySelector<HTMLElement>(`[data-folder-card="${selectedId ?? 'all'}"]`) ?? null);
  }, [selectedId, folders?.length, reveal, strip.ref]);

  const fade = 'pointer-events-none absolute inset-y-0 z-[1] w-12 transition-opacity duration-300';
  const arrow = (shown: boolean) => `absolute top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-slate-200/80 bg-white/90 text-slate-500 shadow-[0_4px_16px_rgba(35,42,80,.12)] backdrop-blur transition duration-200 hover:scale-105 hover:text-indigo-600 focus-visible:opacity-100 md:grid ${shown ? 'opacity-0 group-hover:opacity-100' : 'pointer-events-none opacity-0'}`;
  return <section aria-label="단어장 목록" className="group relative">
    <div ref={strip.ref} onScroll={onScroll} {...strip.handlers}
      className={`scrollbar-hide relative -mx-1 -my-2 flex gap-3 overflow-x-auto overscroll-x-contain px-1 py-2 ${strip.grabbing ? 'cursor-grabbing select-none [&_*]:cursor-grabbing' : ''}`}>
      <FolderCard id="all" name="전체 단어" icon={<Library size={18} />} count={total} due={totalDue} active={selectedId === null} onClick={() => onSelect(null)} />
      <button onClick={() => setCreating(true)} className={`${CARD_SIZE} flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-indigo-200 bg-white/60 text-xs font-bold text-indigo-600 transition hover:border-indigo-400 hover:bg-indigo-50/50`}>
        <FolderPlus size={20} /> 새 단어장
      </button>
      {folders?.map(folder => <FolderCard key={folder.id} id={folder.id} name={folder.name} icon={<FolderIcon size={18} />} count={stats.get(folder.id)?.count ?? 0} due={stats.get(folder.id)?.due ?? 0}
        active={selectedId === folder.id} dropping={over === folder.id} onClick={() => onSelect(folder.id)} {...propsFor(folder)} />)}
      <div aria-disabled="true" title="로그인·DB 기능과 함께 제공될 예정이에요" className={`${CARD_SIZE} flex cursor-not-allowed flex-col justify-between rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 p-3.5 text-slate-400`}>
        <div className="flex items-center justify-between"><Library size={18} /><SoonBadge /></div>
        <div><div className="text-[13px] font-bold">기본 토익 1,000</div><div className="text-[11px]">로그인과 함께 제공 예정</div></div>
      </div>
    </div>
    <div className={`${fade} -left-1 bg-gradient-to-r from-[#f7f8fc] via-[#f7f8fc]/70 to-transparent ${edges.left ? 'opacity-100' : 'opacity-0'}`} />
    <div className={`${fade} -right-1 bg-gradient-to-l from-[#f7f8fc] via-[#f7f8fc]/70 to-transparent ${edges.right ? 'opacity-100' : 'opacity-0'}`} />
    <button onClick={() => page(-1)} aria-label="이전 단어장들" aria-hidden={!edges.left} tabIndex={edges.left ? 0 : -1} className={`${arrow(edges.left)} -left-4`}><ChevronLeft size={18} /></button>
    <button onClick={() => page(1)} aria-label="다음 단어장들" aria-hidden={!edges.right} tabIndex={edges.right ? 0 : -1} className={`${arrow(edges.right)} -right-4`}><ChevronRight size={18} /></button>
    {creating && <FolderNameDialog onClose={() => setCreating(false)} onDone={folder => { setCreating(false); onSelect(folder.id); }} />}
  </section>;
}

/** 단어장 카드 크기: 높이·너비 고정, 가로 스크롤에서 줄어들지 않게 */
const CARD_SIZE = 'h-[92px] w-[156px] shrink-0 sm:w-[176px]';

function FolderCard({ id, name, icon, count, due, active, dropping, onClick, ...dropHandlers }: {
  id: string; name: string; icon: ReactNode; count: number; due: number; active: boolean; dropping?: boolean; onClick: () => void;
  onDragOver?: (event: DragEvent) => void; onDragLeave?: () => void; onDrop?: (event: DragEvent) => void;
}) {
  return <button onClick={onClick} aria-pressed={active} data-folder-card={id} title={name} {...dropHandlers}
    className={`${CARD_SIZE} flex flex-col justify-between rounded-2xl border p-3.5 text-left transition ${dropping ? 'border-indigo-500 bg-indigo-100 ring-4 ring-indigo-100' : active ? 'border-indigo-300 bg-indigo-50 shadow-sm' : 'border-[#eaecf2] bg-white hover:border-indigo-200 hover:bg-indigo-50/30'}`}>
    <div className="flex items-center justify-between gap-2">
      <span className={active ? 'text-indigo-600' : 'text-indigo-400'}>{icon}</span>
      {due > 0 && <span className="rounded-md bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">복습 {due}</span>}
    </div>
    <div className="min-w-0">
      <div className={`truncate text-[13px] font-bold ${active ? 'text-indigo-800' : 'text-slate-700'}`}>{name}</div>
      <div className="text-[11px] text-slate-400">단어 {count}개</div>
    </div>
  </button>;
}

function FolderHeader({ folder, count, due }: { folder: Folder | null; count: number; due: number }) {
  const { navigate } = useNav();
  const [renaming, setRenaming] = useState(false);

  const test = async () => {
    await setSetting('testScope', folder?.id ?? null);
    navigate('test');
  };
  const remove = async () => {
    if (!folder) return;
    const warning = count
      ? `'${folder.name}' 단어장을 삭제할까요?\n안의 단어 ${count}개와 학습 기록·예문도 함께 삭제돼요. 남기고 싶은 단어는 먼저 다른 단어장으로 옮겨 주세요.`
      : `'${folder.name}' 단어장을 삭제할까요?`;
    if (!window.confirm(warning)) return;
    await deleteFolder(folder.id);
    navigate('words');
  };

  return <Card className="mt-5">
    <div className="flex flex-wrap items-center gap-2">
      <div className="mr-auto min-w-0">
        <div className="text-[11px] font-semibold text-slate-400">{folder ? '단어장' : '모든 단어장'}</div>
        <h2 className="flex items-center gap-1 truncate text-lg font-extrabold">{folder?.name ?? '전체 단어'}
          {folder && <button onClick={() => setRenaming(true)} className={btn.ghost} aria-label="단어장 이름 바꾸기" title="이름 바꾸기"><Pencil size={13} /></button>}
        </h2>
        <p className="text-xs text-slate-500">단어 {count}개{due ? ` · 오늘 복습 ${due}개` : ''}</p>
      </div>
      <button onClick={() => navigate('study', folder?.id ?? null)} disabled={!count} className={btn.primary}><Layers size={15} /> 암기 모드</button>
      <button onClick={test} disabled={!count} className={btn.secondary}><ListChecks size={15} /> {folder ? '이 단어장 테스트' : '전체 테스트'}</button>
      {folder && <button onClick={remove} className={btn.danger} aria-label="단어장 삭제" title="단어장 삭제"><Trash2 size={14} /> 삭제</button>}
    </div>
    {renaming && folder && <FolderNameDialog folder={folder} onClose={() => setRenaming(false)} onDone={() => setRenaming(false)} />}
  </Card>;
}

/* ───────── 단어 추가 ───────── */

function AddWordForm({ folders, currentFolderId }: { folders: Folder[]; currentFolderId: string | null }) {
  const settings = useSettings();
  const [word, setWord] = useState('');
  const [meaning, setMeaning] = useState('');
  const [choice, setChoice] = useState('');
  const [newName, setNewName] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const wordRef = useRef<HTMLInputElement>(null);
  const meaningRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  // 기본 선택: 지금 연 단어장 → 마지막으로 단어를 넣은 단어장 → 첫 단어장 → 새 단어장
  const exists = (id: string | null | undefined): id is string => !!id && folders.some(folder => folder.id === id);
  const fallback = exists(currentFolderId) ? currentFolderId : exists(settings?.lastFolderId) ? settings!.lastFolderId! : folders[0]?.id ?? NEW_FOLDER;
  const target = choice === NEW_FOLDER || exists(choice) ? choice : fallback;
  useEffect(() => { setChoice(''); }, [currentFolderId]);
  // 단어장이 하나도 없을 때만 첫 단어장 이름을 미리 채워 둔다. 다른 곳에서 단어장이 생기면 미리 채운 이름은 지운다.
  useEffect(() => {
    if (!settings) return;
    setNewName(name => (!folders.length ? name || FIRST_FOLDER_NAME : name === FIRST_FOLDER_NAME ? '' : name));
  }, [settings, folders.length]);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!word.trim()) { wordRef.current?.focus(); return; }
    if (!meaning.trim()) { meaningRef.current?.focus(); return; }
    let folderTarget: FolderTarget;
    if (target === NEW_FOLDER) {
      const problem = checkNewFolderName(newName);
      if (problem) { setMessage({ tone: 'error', text: problem }); nameRef.current?.focus(); return; }
      folderTarget = { newFolderName: newName };
    } else {
      folderTarget = { folderId: target };
    }
    try {
      const result = await addWord(word, meaning, folderTarget);
      if (result.ok) {
        setMessage({ tone: 'success', text: `'${result.word.word}'을(를) '${result.folder.name}'에 저장했어요.${result.folderCreated ? ' 새 단어장을 만들었어요.' : ''}` });
        setWord(''); setMeaning(''); setNewName('');
        setChoice(result.folder.id);
        void setSetting('lastFolderId', result.folder.id);
        wordRef.current?.focus();
      } else if (result.reason === 'duplicate') {
        setMessage({ tone: 'error', text: `'${word.trim()}'은(는) 이미 '${result.existingFolder?.name ?? '다른'}' 단어장에 있는 단어예요.` });
      } else {
        setMessage({ tone: 'error', text: '단어와 뜻을 모두 입력해 주세요.' });
      }
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof FolderError ? error.message : '저장하지 못했어요. 다시 시도해 주세요.' });
    }
  };

  return <Card>
    <h2 className="mb-1 flex items-center gap-2 text-sm font-bold"><Plus size={16} className="text-indigo-600" /> 단어 추가</h2>
    <p className="mb-4 text-[11px] text-slate-400">Enter를 누르면 고른 단어장에 바로 저장돼요.</p>
    <form onSubmit={submit} className="space-y-2.5">
      <input ref={wordRef} value={word} onChange={event => setWord(event.target.value)} placeholder="영어 단어 (예: allocate)" aria-label="영어 단어" autoComplete="off" spellCheck={false} className={inputClass} />
      <input ref={meaningRef} value={meaning} onChange={event => setMeaning(event.target.value)} placeholder="뜻 (예: 할당하다, 배분하다)" aria-label="뜻" autoComplete="off" className={inputClass} />
      <div>
        <label htmlFor="add-folder" className="mb-1.5 block text-[11px] font-semibold text-slate-500">추가할 단어장</label>
        <select id="add-folder" value={target} onChange={event => { setChoice(event.target.value); setMessage(null); }} className={`${inputClass} font-semibold`}>
          {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
          <option value={NEW_FOLDER}>＋ 새 단어장에 추가…</option>
        </select>
        {target === NEW_FOLDER && <input ref={nameRef} value={newName} onChange={event => setNewName(event.target.value)} placeholder="새 단어장 이름 (예: 토익 Day 1)"
          aria-label="새 단어장 이름" autoComplete="off" className={`${inputClass} mt-2`} />}
      </div>
      <button type="submit" className={`${btn.primary} w-full`}><Plus size={15} /> 저장</button>
    </form>
    {message && <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div>}
  </Card>;
}

const lineList = (lines: number[]) => `줄 ${lines.slice(0, 10).join(', ')}${lines.length > 10 ? ' …' : ''}`;

/** 일괄 입력 결과 안내 문구 */
function describeBulkResult(result: BulkAddResult): { tone: Tone; text: string } {
  const parts: string[] = [];
  const remainingLines = result.remaining ? result.remaining.split('\n').length : 0;
  if (result.added && result.folder) parts.push(`'${result.folder.name}' 단어장${result.folderCreated ? '을 새로 만들고' : '에'} ${result.added}개 추가했어요.`);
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

function BulkAdd({ folders, counts }: { folders: Folder[]; counts: Map<string, number> }) {
  const settings = useSettings();
  const { navigate } = useNav();
  const aiEnabled = !!settings?.geminiApiKey.trim();
  const [text, setText] = useState('');
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);
  const [result, setResult] = useState<BulkAddResult | null>(null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const lineCount = text.split(/\r\n|\r|\n/).filter(line => line.trim()).length;

  // 붙여넣은 뒤 "일괄 추가"를 누르면 먼저 새 단어장을 만들지 물어본다.
  const ask = () => {
    if (!text.trim()) { setResult(null); setMessage({ tone: 'error', text: '추가할 단어를 붙여넣어 주세요.' }); return; }
    setPicking(true);
  };

  const run = async (target: FolderTarget) => {
    setPicking(false);
    setSaving(true);
    setMessage(null);
    setResult(null);
    try {
      const outcome = await bulkAdd(text, target, { onProgress: (done, total) => setProgress({ done, total }) });
      setText(outcome.remaining);
      setResult(outcome);
      setMessage(describeBulkResult(outcome));
      if (outcome.folder) void setSetting('lastFolderId', outcome.folder.id);
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof FolderError ? error.message : '저장하지 못했어요. 다시 시도해 주세요.' });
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
      {' '}추가할 때 넣을 단어장을 물어봐요.
    </p>
    <textarea value={text} onChange={event => setText(event.target.value)} readOnly={saving} aria-label="일괄 입력" spellCheck={false}
      placeholder={aiEnabled ? 'allocate - 할당하다\nrevenue budget invoice deadline\nnegotiate 협상하다, carry out' : 'allocate\t할당하다, 배분하다\nrevenue - 수익\nnegotiate: 협상하다'}
      className={`${inputClass} h-[104px] resize-y font-mono text-[13px] leading-6`} />
    <button onClick={ask} disabled={saving} className={`${btn.secondary} mt-2.5 w-full`}>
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
    {picking && <FolderPickerDialog title="새 단어장을 만들어 넣을까요?" folders={folders} counts={counts} initial={NEW_FOLDER} confirmLabel="일괄 추가"
      description={<>입력한 {lineCount}줄을 넣을 단어장을 골라 주세요. 새 이름을 적으면 단어장을 만들어 넣고, 기존 단어장을 고를 수도 있어요.</>}
      onConfirm={target => { void run(target); }} onClose={() => setPicking(false)} />}
  </Card>;
}

/* ───────── 단어 목록 ───────── */

function WordList({ words, folders, counts, selected, checked, setChecked, notice, onMove, onDragChange }: {
  words: Word[] | undefined;
  folders: Folder[];
  counts: Map<string, number>;
  selected: Folder | null;
  checked: Set<string>;
  setChecked: (next: Set<string>) => void;
  notice: { tone: Tone; text: string } | null;
  onMove: (ids: string[], target: FolderTarget) => Promise<void>;
  onDragChange: (dragging: boolean) => void;
}) {
  const today = useToday();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('recent');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [moving, setMoving] = useState<string[] | null>(null);
  const folderNames = useMemo(() => new Map(folders.map(folder => [folder.id, folder.name])), [folders]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = (words ?? []).filter(word => !needle || word.wordKey.includes(needle) || word.meaning.toLowerCase().includes(needle));
    const sorters: Record<SortKey, (a: Word, b: Word) => number> = {
      recent: (a, b) => b.createdAt - a.createdAt,
      alpha: (a, b) => a.wordKey.localeCompare(b.wordKey, 'en'),
      wrong: (a, b) => b.wrongCount - a.wrongCount || wrongRate(b) - wrongRate(a) || a.wordKey.localeCompare(b.wordKey, 'en')
    };
    return list.sort(sorters[sort]);
  }, [words, query, sort]);

  const page = visible.slice(0, limit);
  const present = new Set((words ?? []).map(word => word.id));
  const selectedIds = [...checked].filter(id => present.has(id));
  const allChecked = page.length > 0 && page.every(word => checked.has(word.id));
  const toggle = (id: string) => {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id); else next.add(id);
    setChecked(next);
  };
  const toggleAll = () => setChecked(allChecked ? new Set() : new Set([...checked, ...page.map(word => word.id)]));
  const moveInitial = folders.find(folder => folder.id !== selected?.id)?.id ?? NEW_FOLDER;

  return <Card className="mt-5">
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <h2 className="mr-auto text-sm font-bold">저장된 단어 <span className="text-indigo-600">{words?.length ?? 0}</span>개{selected && <span className="ml-1.5 text-xs font-semibold text-slate-400">· {selected.name}</span>}</h2>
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

    {page.length > 0 && <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
      <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-600">
        <input type="checkbox" checked={allChecked} onChange={toggleAll} className="h-4 w-4 accent-indigo-600" aria-label="보이는 단어 모두 선택" /> 모두 선택
      </label>
      {selectedIds.length > 0 ? <>
        <span className="font-bold text-indigo-700">{selectedIds.length}개 선택됨</span>
        <button onClick={() => setMoving(selectedIds)} className={`${btn.primary} ml-auto px-3 py-1.5`}><FolderInput size={14} /> 다른 단어장으로 이동</button>
        <button onClick={() => setChecked(new Set())} className={btn.ghost}>선택 해제</button>
      </> : <span className="ml-auto hidden text-[11px] text-slate-400 md:inline">단어를 끌어 단어장에 놓아도 옮겨져요.</span>}
    </div>}
    {notice && <div className="mb-2"><Notice tone={notice.tone}>{notice.text}</Notice></div>}

    {!words ? <p className="py-10 text-center text-xs text-slate-400">불러오는 중…</p> :
      !visible.length ? <p className="py-10 text-center text-xs text-slate-400">{words.length ? '조건에 맞는 단어가 없어요.' : selected ? '이 단어장은 비어 있어요. 위에서 단어를 추가하거나 다른 단어장의 단어를 옮겨 오세요.' : '아직 단어가 없어요. 위에서 첫 단어를 추가해 보세요.'}</p> :
      <ul className="divide-y divide-slate-100">
        {page.map(word => <WordRow key={word.id} word={word} due={isDue(word, today)} folderName={selected ? null : folderNames.get(word.folderId) ?? null}
          checked={checked.has(word.id)} onToggle={() => toggle(word.id)} onMove={() => setMoving([word.id])}
          dragIds={() => (checked.has(word.id) ? selectedIds : [word.id])} onDragChange={onDragChange} />)}
      </ul>}
    {visible.length > limit && <button onClick={() => setLimit(limit + PAGE_SIZE)} className={`${btn.ghost} mx-auto mt-3 flex`}><ChevronDown size={14} /> 더 보기 ({visible.length - limit}개 남음)</button>}
    {moving && <FolderPickerDialog title={`${moving.length}개 단어를 옮길 단어장`} folders={folders} counts={counts} initial={moveInitial} confirmLabel="옮기기"
      description="고른 단어장으로 옮겨요. 학습 기록과 예문은 그대로 따라가요."
      onConfirm={async target => { await onMove(moving, target); setMoving(null); }} onClose={() => setMoving(null)} />}
  </Card>;
}

function WordRow({ word, due, folderName, checked, onToggle, onMove, dragIds, onDragChange }: {
  word: Word; due: boolean; folderName: string | null; checked: boolean; onToggle: () => void; onMove: () => void; dragIds: () => string[];
  onDragChange: (dragging: boolean) => void;
}) {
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

  return <li className={`py-3 ${checked ? 'bg-indigo-50/40' : ''}`} draggable
    onDragStart={event => {
      event.dataTransfer.setData(WORD_DRAG_TYPE, JSON.stringify(dragIds()));
      event.dataTransfer.effectAllowed = 'move';
      // dragstart 안에서 화면을 바꾸면 끌기가 바로 취소되는 브라우저가 있어 한 박자 늦게 막대를 띄운다.
      window.setTimeout(() => onDragChange(true), 0);
    }}
    onDragEnd={() => onDragChange(false)}>
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
      <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`${word.word} 선택`} className="mt-1.5 h-4 w-4 shrink-0 accent-indigo-600" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2.5">
          <span className="text-[15px] font-bold text-slate-800">{word.word}</span>
          <span className="text-[13px] text-slate-600">{word.meaning}</span>
          {word.source === 'toeic' && <span className="rounded bg-sky-50 px-1.5 text-[10px] font-semibold text-sky-600">토익</span>}
          {folderName && <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 text-[10px] font-semibold text-slate-500"><FolderIcon size={10} />{folderName}</span>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <WordStats word={word} />
          <span className="text-[11px] text-slate-400">{word.nextReviewAt === null ? '학습 전' : due ? <b className="text-indigo-600">오늘 복습</b> : `다음 복습 ${word.nextReviewAt.slice(5).replace('-', '/')}`}</span>
        </div>
      </div>
      <div className="flex items-center gap-0.5">
        <ExampleButton open={showExamples} onToggle={() => setShowExamples(!showExamples)} />
        <button onClick={onMove} className={btn.ghost} aria-label={`${word.word} 이동`} title="다른 단어장으로 이동"><FolderInput size={14} /></button>
        <button onClick={startEdit} className={btn.ghost} aria-label={`${word.word} 수정`}><Pencil size={14} /></button>
        <button onClick={remove} className={btn.danger} aria-label={`${word.word} 삭제`}><Trash2 size={14} /></button>
      </div>
    </div>
    {showExamples && <ExamplePanel wordId={word.id} word={word.word} />}
  </li>;
}
