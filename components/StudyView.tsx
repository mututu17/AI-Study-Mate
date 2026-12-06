'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, ChevronLeft, ChevronRight, Eye, EyeOff, Folder as FolderIcon, Layers, ListChecks, Shuffle, Trophy } from 'lucide-react';
import { shuffle } from '@/lib/quiz';
import { db, type Word } from '@/storage/db';
import { setSetting, useSettings, type StudySide } from '@/storage/settings';
import { useNav } from './nav';
import { Card, Heading, WordStats, btn } from './ui';

/** 이만큼(px) 넘게 밀면 카드를 넘긴다 */
const SWIPE_DISTANCE = 80;
const FLY_MS = 220;

/** 암기 모드: 단어장의 단어를 카드로 한 장씩 본다. folderId가 null이면 모든 단어장 */
export default function StudyView({ folderId }: { folderId: string | null }) {
  const { navigate } = useNav();
  const settings = useSettings();
  const side: StudySide = settings?.studySide ?? 'word';
  const folder = useLiveQuery(async () => (folderId ? (await db.folders.get(folderId)) ?? null : null), [folderId]);
  const words = useLiveQuery(() => (folderId ? db.words.where('folderId').equals(folderId).sortBy('createdAt') : db.words.orderBy('createdAt').toArray()), [folderId]);
  const folderNames = useLiveQuery(async () => new Map((await db.folders.toArray()).map(item => [item.id, item.name])), []);

  const [order, setOrder] = useState<string[] | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);

  // 카드는 항상 무작위 순서로 보여 준다(추가한 순서대로 외우지 않도록). 단어장을 바꾸면 새로 섞어 처음부터.
  // 공부하는 중에 단어가 추가·삭제되면 지금 순서는 유지하고, 새 단어는 섞어서 뒤에 붙인다.
  useEffect(() => { setOrder(null); setIndex(0); setRevealed(false); }, [folderId]);
  useEffect(() => {
    if (!words) return;
    const ids = words.map(word => word.id);
    setOrder(current => {
      if (!current) return shuffle(ids);
      const present = new Set(ids);
      const known = new Set(current);
      return [...current.filter(id => present.has(id)), ...shuffle(ids.filter(id => !known.has(id)))];
    });
  }, [words]);

  const cards = useMemo(() => {
    const byId = new Map((words ?? []).map(word => [word.id, word]));
    return (order ?? []).map(id => byId.get(id)).filter((word): word is Word => !!word);
  }, [words, order]);
  const total = cards.length;
  const position = Math.min(index, total);
  const finished = total > 0 && position >= total;
  const card = finished ? null : cards[position] ?? null;

  const go = useCallback((delta: number) => {
    setIndex(current => Math.max(0, Math.min(total, current + delta)));
    setRevealed(false);
  }, [total]);

  /** 새로 섞어 처음부터. 바로 전과 같은 카드로 시작하지 않게 한다. */
  const reshuffle = () => {
    let next = shuffle((words ?? []).map(word => word.id));
    if (next.length > 1 && next[0] === cards[0]?.id) next = [...next.slice(1), next[0]];
    setOrder(next);
    setIndex(0);
    setRevealed(false);
  };

  const testThis = async () => {
    await setSetting('testScope', folderId);
    navigate('test');
  };

  // 키보드: ←/→ 넘기기, Space·Enter 정답 보기
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); go(1); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); go(-1); }
      else if ((event.key === ' ' || event.key === 'Enter') && card && target?.tagName !== 'BUTTON') { event.preventDefault(); setRevealed(value => !value); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, card]);

  const title = folderId ? folder?.name ?? '' : '모든 단어장';
  const back = () => navigate('words', folderId);

  if (folderId && folder === null) {
    return <Card className="mx-auto max-w-[520px] text-center">
      <p className="py-6 text-sm text-slate-500">단어장을 찾을 수 없어요. 삭제되었을 수 있어요.</p>
      <button onClick={() => navigate('words')} className={btn.secondary}><ArrowLeft size={14} /> 단어장으로</button>
    </Card>;
  }

  return <>
    <button onClick={back} className={`${btn.ghost} -ml-2 mb-3`}><ArrowLeft size={14} /> {folderId ? `${title} 단어장` : '단어장'}으로</button>
    <Heading icon={<Layers size={19} />} title="암기 모드" subtitle={`${title}${title ? ' · ' : ''}카드를 넘기며 영어나 뜻 한쪽만 보고 떠올려 보세요.`} />

    <div className="mx-auto max-w-[560px]">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="카드에 보여 줄 쪽" className="inline-flex rounded-xl bg-slate-100 p-1">
          {([['word', '영어만 보기'], ['meaning', '뜻만 보기']] as [StudySide, string][]).map(([value, label]) =>
            <button key={value} onClick={() => { void setSetting('studySide', value); setRevealed(false); }} aria-pressed={side === value}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${side === value ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{label}</button>)}
        </div>
        <button onClick={reshuffle} disabled={total < 2} title="카드 순서를 새로 섞고 처음부터 봐요" className={btn.ghost}><Shuffle size={14} /> 다시 섞기</button>
        <span className="ml-auto text-xs font-bold text-slate-500" aria-live="polite">{total ? `${Math.min(position + 1, total)} / ${total}` : ''}</span>
      </div>
      <div className="mb-5 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${total ? (Math.min(position + (finished ? 0 : 1), total) / total) * 100 : 0}%` }} /></div>

      {words === undefined ? <p className="py-16 text-center text-xs text-slate-400">불러오는 중…</p> :
        !total ? <Card className="text-center">
          <p className="py-6 text-sm text-slate-500">이 단어장에는 아직 단어가 없어요.</p>
          <button onClick={back} className={btn.secondary}>단어 추가하러 가기</button>
        </Card> :
        finished ? <Card className="text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-amber-50 text-amber-500"><Trophy size={26} /></div>
          <h2 className="text-lg font-extrabold">{total}개를 모두 봤어요</h2>
          <p className="mt-1 text-xs text-slate-500">한 번 더 보거나, 테스트로 얼마나 외웠는지 확인해 보세요.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button onClick={reshuffle} className={btn.secondary}><Shuffle size={14} /> 다시 섞어서 보기</button>
            <button onClick={testThis} className={btn.primary}><ListChecks size={15} /> {folderId ? '이 단어장 테스트' : '전체 테스트'}</button>
          </div>
        </Card> :
        card && <SwipeCard key={`${card.id}-${position}`} word={card} side={side} revealed={revealed} folderName={folderId ? null : folderNames?.get(card.folderId) ?? null}
          canGoBack={position > 0} onToggle={() => setRevealed(value => !value)} onSwipe={go} />}

      {total > 0 && !finished && <>
        <div className="mt-5 flex items-center justify-center gap-2">
          <button onClick={() => go(-1)} disabled={position === 0} className={btn.secondary} aria-label="이전 단어"><ChevronLeft size={16} /> 이전</button>
          <button onClick={() => setRevealed(value => !value)} className={`${btn.secondary} min-w-[120px]`}>{revealed ? <><EyeOff size={15} /> 가리기</> : <><Eye size={15} /> {side === 'word' ? '뜻 보기' : '영어 보기'}</>}</button>
          <button onClick={() => go(1)} className={btn.primary} aria-label="다음 단어">다음 <ChevronRight size={16} /></button>
        </div>
        <p className="mt-3 text-center text-[11px] text-slate-400">카드를 왼쪽으로 밀면 다음, 오른쪽으로 밀면 이전 단어 · 카드를 누르면 {side === 'word' ? '뜻이' : '영어가'} 보여요<span className="hidden md:inline"> · 키보드 ← → , Space</span></p>
      </>}
    </div>
  </>;
}

/** 끌어서 넘기는 카드. 짧게 누르면 뒤집고, 충분히 밀면 그 방향으로 날아간 뒤 onSwipe를 부른다. */
function SwipeCard({ word, side, revealed, folderName, canGoBack, onToggle, onSwipe }: {
  word: Word; side: StudySide; revealed: boolean; folderName: string | null; canGoBack: boolean;
  onToggle: () => void; onSwipe: (delta: number) => void;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [flying, setFlying] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const flyOut = (delta: 1 | -1) => {
    setFlying(true);
    setDx(delta === 1 ? -window.innerWidth : window.innerWidth);
    timer.current = window.setTimeout(() => onSwipe(delta), FLY_MS);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (flying || (event.pointerType === 'mouse' && event.button !== 0)) return;
    start.current = { x: event.clientX, y: event.clientY };
    moved.current = false;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const distance = event.clientX - start.current.x;
    if (Math.abs(distance) > 6 || Math.abs(event.clientY - start.current.y) > 6) moved.current = true;
    setDx(distance);
  };
  const finish = (event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    if (!start.current) return;
    const distance = event.clientX - start.current.x;
    start.current = null;
    setDragging(false);
    if (!cancelled && distance <= -SWIPE_DISTANCE) flyOut(1);
    else if (!cancelled && distance >= SWIPE_DISTANCE && canGoBack) flyOut(-1);
    else {
      setDx(0);
      if (!cancelled && !moved.current) onToggle();
    }
  };

  const front = side === 'word' ? word.word : word.meaning;
  const back = side === 'word' ? word.meaning : word.word;
  const hint = dx <= -SWIPE_DISTANCE / 2 ? '다음' : dx >= SWIPE_DISTANCE / 2 && canGoBack ? '이전' : null;

  return <div className="animate-[card-in_.18s_ease-out]">
    <div role="button" tabIndex={0} aria-label={`${front} 카드. ${revealed ? `${side === 'word' ? '뜻' : '영어'}: ${back}` : '누르면 정답이 보여요'}`}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)}
      style={{ transform: `translateX(${dx}px) rotate(${dx / 24}deg)`, transition: dragging ? 'none' : `transform ${FLY_MS}ms ease-out`, touchAction: 'pan-y' }}
      className="relative flex min-h-[300px] cursor-grab select-none flex-col items-center justify-center rounded-3xl border border-[#e3e6f0] bg-white px-6 py-10 text-center shadow-[0_12px_40px_rgba(35,42,80,.08)] active:cursor-grabbing">
      {hint && <span className={`absolute top-4 rounded-lg px-2 py-1 text-[11px] font-bold ${hint === '다음' ? 'right-4 bg-indigo-50 text-indigo-600' : 'left-4 bg-slate-100 text-slate-500'}`}>{hint}</span>}
      {folderName && <span className="absolute left-1/2 top-4 inline-flex max-w-[50%] -translate-x-1/2 truncate items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500"><FolderIcon size={10} />{folderName}</span>}
      <div className="mb-3 text-[11px] font-bold uppercase tracking-widest text-indigo-400">{side === 'word' ? 'English' : '뜻'}</div>
      <div className={`break-words font-extrabold text-slate-800 ${side === 'word' ? 'text-[34px] leading-tight' : 'text-2xl leading-snug'}`}>{front}</div>
      {revealed
        ? <div className="mt-7 w-full border-t border-dashed border-slate-200 pt-6">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-widest text-emerald-500">{side === 'word' ? '뜻' : 'English'}</div>
            <div className={`break-words font-bold text-emerald-700 ${side === 'word' ? 'text-xl' : 'text-[28px]'}`}>{back}</div>
            <div className="mt-4 flex justify-center"><WordStats word={word} /></div>
          </div>
        : <div className="mt-8 text-xs text-slate-400">누르면 {side === 'word' ? '뜻이' : '영어가'} 보여요</div>}
    </div>
  </div>;
}
