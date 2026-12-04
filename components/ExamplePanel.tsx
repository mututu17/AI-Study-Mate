'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { LoaderCircle, MessageSquareQuote, Plus, Settings as SettingsIcon, Trash2 } from 'lucide-react';
import { GeminiError } from '@/lib/gemini';
import { deleteExample, ensureExample, generateAndSaveExample, getExamples } from '@/storage/examples';
import { useNav } from './nav';
import { btn } from './ui';

/** "예문 보기" 토글 버튼 */
export function ExampleButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <button onClick={onToggle} aria-expanded={open} className={`${btn.ghost} ${open ? 'bg-indigo-50 text-indigo-700' : ''}`}>
    <MessageSquareQuote size={14} /> {open ? '예문 닫기' : '예문 보기'}
  </button>;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function Highlight({ sentence, word }: { sentence: string; word: string }) {
  const parts = sentence.split(new RegExp(`(${escapeRegExp(word)})`, 'i'));
  return <>{parts.map((part, index) => index % 2 ? <b key={index} className="text-indigo-700">{part}</b> : <Fragment key={index}>{part}</Fragment>)}</>;
}

/**
 * 저장된 예문이 있으면 바로 보여주고, 없을 때만 Gemini를 호출해 만든 뒤 영구 저장한다.
 * "예문 하나 더"는 기존 예문 아래에 계속 추가한다.
 */
export default function ExamplePanel({ wordId, word }: { wordId: string; word: string }) {
  const examples = useLiveQuery(() => getExamples(wordId), [wordId]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<GeminiError | null>(null);
  const { navigate } = useNav();
  const autoTried = useRef(false);

  const run = async (task: () => Promise<unknown>) => {
    setLoading(true);
    setError(null);
    try {
      await task();
    } catch (cause) {
      setError(cause instanceof GeminiError ? cause : new GeminiError('other', '예문을 만들지 못했어요. 다시 시도해 주세요.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (autoTried.current) return;
    autoTried.current = true;
    void run(() => ensureExample(wordId));
  }, [wordId]);

  return <div className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5">
    {examples && examples.length > 0 && <ol className="space-y-2.5">
      {examples.map(example => <li key={example.id} className="group flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-relaxed text-slate-800"><Highlight sentence={example.sentence} word={word} /></p>
          <p className="text-xs leading-relaxed text-slate-500">{example.translation}</p>
        </div>
        <button onClick={() => deleteExample(example.id)} aria-label="예문 삭제" title="예문 삭제" className={btn.danger}><Trash2 size={13} /></button>
      </li>)}
    </ol>}
    {loading && <p className="flex items-center gap-2 py-1 text-xs text-indigo-600"><LoaderCircle size={14} className="animate-spin" /> Gemini가 예문을 만들고 있어요…</p>}
    {error && <div role="alert" className="mt-1 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-relaxed text-rose-700">
      {error.message}
      {(error.kind === 'no-key' || error.kind === 'auth' || error.kind === 'model') &&
        <button onClick={() => navigate('settings')} className="ml-2 inline-flex items-center gap-1 font-bold underline"><SettingsIcon size={12} /> 설정으로 이동</button>}
    </div>}
    {examples && (examples.length > 0 || error) && <button onClick={() => run(() => generateAndSaveExample(wordId))} disabled={loading} className={`${btn.ghost} mt-2 text-indigo-700`}>
      {loading ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />} {examples.length ? '예문 하나 더' : '다시 시도'}
    </button>}
  </div>;
}
