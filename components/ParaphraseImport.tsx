'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, Check, ChevronUp, ClipboardPaste, FileSpreadsheet, Folder as FolderIcon, ListPlus, LoaderCircle, Trash2, Upload, X } from 'lucide-react';
import { decodeText } from '@/lib/csv';
import { uuid } from '@/lib/id';
import { DRAFT_PROBLEM_MESSAGE, checkDraft, paraphraseKey, parseParaphraseText, type ParaphraseDraft } from '@/lib/paraphrase';
import { parseParaphraseCsv } from '@/lib/paraphrase-csv';
import type { ParaphraseSet } from '@/storage/db';
import { cleanFolderName } from '@/storage/folders';
import {
  MAX_SET_NAME, SET_NAME_MESSAGE, SetError, addParaphrases, applyCsvImport, checkSetName, findSavedPairs, nextSetName, planCsvImport, type CsvImportPlan
} from '@/storage/paraphrases';
import { Card, Notice, btn, inputBase, inputClass } from './ui';

const NEW_SET = 'new';

type Tone = 'success' | 'error' | 'warn';
type Message = { tone: Tone; text: string } | null;

interface Row extends ParaphraseDraft {
  id: string;
  include: boolean;
}

interface CsvPreview {
  fileName: string;
  encoding: 'utf-8' | 'euc-kr';
  plan: CsvImportPlan;
}

const lineList = (lines: number[]) => `줄 ${lines.slice(0, 10).join(', ')}${lines.length > 10 ? ' …' : ''}`;

/** 세트 칸이 빈 줄을 넣을 세트: 보고 있는 세트 → 파일 이름 → '패러프레이징 N' */
function csvDefaultSet(fileName: string, sets: ParaphraseSet[], currentSetId: string | null): string {
  const current = sets.find(set => set.id === currentSetId);
  if (current) return current.name;
  return cleanFolderName(fileName.replace(/\.[^.]*$/, '')).slice(0, MAX_SET_NAME).trim() || nextSetName(sets);
}

/**
 * 쌍 추가하기: CSV 파일로 한꺼번에 가져오거나, 텍스트를 붙여넣어 목록에서 확인·수정한 뒤 세트에 저장한다.
 * 저장된 쌍이 하나도 없으면 펼쳐 두고, 있으면 접어 둔다.
 * onSaved: 쌍을 넣은 세트 (여러 세트에 나눠 넣었으면 null)
 */
export default function ParaphraseImport({ sets, currentSetId, empty, onSaved }: { sets: ParaphraseSet[]; currentSetId: string | null; empty: boolean; onSaved: (set: ParaphraseSet | null) => void }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Message>(null);
  const [csv, setCsv] = useState<CsvPreview | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvNotice, setCsvNotice] = useState<Message>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // 비어 있어 펼쳐 둔 카드는 첫 쌍을 넣은 뒤에도 결과를 볼 수 있게 펼친 채로 둔다.
  useEffect(() => { if (empty) setOpen(true); }, [empty]);

  /* ───── CSV ───── */

  const pickCsv = async (file: File | undefined) => {
    if (!file) return;
    setCsvBusy(true);
    setCsvNotice(null);
    setCsv(null);
    try {
      const { text: content, encoding } = decodeText(await file.arrayBuffer());
      const plan = await planCsvImport(parseParaphraseCsv(content), csvDefaultSet(file.name, sets, currentSetId));
      setCsv({ fileName: file.name, encoding, plan });
    } catch (error) {
      console.error(error);
      setCsvNotice({ tone: 'error', text: '파일을 읽지 못했어요. CSV 파일이 맞는지 확인해 주세요.' });
    } finally {
      setCsvBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const importCsv = async () => {
    if (!csv) return;
    setCsvBusy(true);
    try {
      const result = await applyCsvImport(csv.plan);
      const issues = csv.plan.issues.length;
      setCsv(null);
      if (!result.added) {
        setCsvNotice({ tone: 'warn', text: '새로 넣은 쌍이 없어요. 모두 이미 저장된 쌍이에요.' });
        return;
      }
      const where = result.sets.length === 1 ? `'${result.sets[0].name}' 세트` : `세트 ${result.sets.length}개`;
      setCsvNotice({
        tone: result.skipped || issues ? 'warn' : 'success',
        text: `${where}에 ${result.added}쌍을 가져왔어요.${result.setsCreated ? ` (새 세트 ${result.setsCreated}개)` : ''}${result.skipped ? ` 이미 있는 쌍 ${result.skipped}개는 건너뛰었어요.` : ''}${issues ? ` 오류 ${issues}줄은 넣지 않았어요.` : ''}`
      });
      onSaved(result.sets.length === 1 ? result.sets[0] : null);
    } catch (error) {
      console.error(error);
      setCsvNotice({ tone: 'error', text: '가져오는 중 문제가 생겨 아무것도 넣지 않았어요. 다시 시도해 주세요.' });
    } finally {
      setCsvBusy(false);
    }
  };

  /* ───── 텍스트 ───── */

  const addText = () => {
    if (!text.trim()) { setNotice({ tone: 'error', text: '추가할 내용을 입력해 주세요.' }); return; }
    const parsed = parseParaphraseText(text);
    setRows(current => [...current, ...parsed.items.map(({ word, paraphrase, meaning }) => ({ word, paraphrase, meaning, id: uuid(), include: true }))]);
    const lines = text.split(/\r\n|\r|\n/);
    setText(parsed.invalidLines.map(line => lines[line - 1]).join('\n'));
    if (!parsed.items.length) {
      setNotice({ tone: 'error', text: `알아볼 수 없어요 (${lineList(parsed.invalidLines)}). 한 줄에 "원래 표현 → 바꿔 쓴 표현 : 뜻" 모양으로 적어 주세요.` });
    } else {
      setNotice({ tone: parsed.invalidLines.length ? 'warn' : 'success', text: `${parsed.items.length}쌍을 아래 목록에 넣었어요.${parsed.invalidLines.length ? ` 알아볼 수 없는 ${parsed.invalidLines.length}줄(${lineList(parsed.invalidLines)})은 입력칸에 남겨 뒀어요.` : ''}` });
    }
  };

  const keys = useMemo(() => rows.map(row => paraphraseKey(row.word, row.paraphrase)), [rows]);
  const saved = useLiveQuery(() => findSavedPairs(keys), [keys.join('\n')]);
  const checked = rows.map((row, index) => {
    const problem = checkDraft(row);
    const savedIn = problem ? undefined : saved?.get(keys[index]);
    const repeated = !problem && keys.indexOf(keys[index]) !== index;
    return { row, problem, savedIn, repeated, savable: row.include && !problem && savedIn === undefined && !repeated };
  });
  const savable = checked.filter(item => item.savable).map(item => item.row);
  const updateRow = (id: string, patch: Partial<Row>) => setRows(current => current.map(row => (row.id === id ? { ...row, ...patch } : row)));

  // 저장할 세트: 지금 보고 있는 세트 → 없으면 새 세트('패러프레이징 N')
  const [choice, setChoice] = useState('');
  const [newName, setNewName] = useState<string | null>(null);
  const exists = (id: string | null) => !!id && sets.some(set => set.id === id);
  const target = choice === NEW_SET || exists(choice) ? choice : exists(currentSetId) ? currentSetId! : NEW_SET;
  const nameValue = newName ?? nextSetName(sets);
  useEffect(() => { setChoice(''); }, [currentSetId]);

  const save = async () => {
    if (!savable.length) return;
    if (target === NEW_SET) {
      const problem = checkSetName(nameValue);
      if (problem) { setNotice({ tone: 'error', text: SET_NAME_MESSAGE[problem] }); return; }
    }
    setSaving(true);
    try {
      const result = await addParaphrases(savable, target === NEW_SET ? { newSetName: nameValue } : { setId: target });
      // 저장한 줄과 이미 있던 쌍은 목록에서 빼고, 체크를 끈 줄·고쳐야 할 줄만 남긴다.
      const keep = new Set(checked.filter(item => !item.row.include || item.problem).map(item => item.row.id));
      setRows(current => current.filter(row => keep.has(row.id)));
      setNewName(null);
      if (result.set) {
        setNotice({ tone: result.skipped ? 'warn' : 'success', text: `'${result.set.name}' 세트${result.setCreated ? '를 새로 만들고' : '에'} ${result.added}쌍을 저장했어요.${result.skipped ? ` 이미 있는 쌍 ${result.skipped}개는 건너뛰었어요.` : ''}` });
        onSaved(result.set);
      } else {
        setNotice({ tone: 'warn', text: '새로 저장한 쌍이 없어요. 모두 이미 저장된 쌍이에요.' });
      }
    } catch (error) {
      setNotice({ tone: 'error', text: error instanceof SetError ? error.message : '저장하지 못했어요. 다시 시도해 주세요.' });
    } finally {
      setSaving(false);
    }
  };

  const pending = rows.length > 0 || csv !== null;
  if (!open && !empty && !pending) {
    return <button onClick={() => setOpen(true)} className={`${btn.secondary} mt-5 w-full`}><ListPlus size={15} /> 쌍 추가하기 (CSV 파일·텍스트)</button>;
  }

  return <Card className="mt-5">
    <div className="mb-3 flex items-center gap-2">
      <h2 className="mr-auto flex items-center gap-2 text-sm font-bold"><ListPlus size={16} className="text-indigo-600" /> 쌍 추가하기</h2>
      {!empty && !pending && <button onClick={() => { setOpen(false); setNotice(null); setCsvNotice(null); }} className={btn.ghost}><ChevronUp size={14} /> 접기</button>}
    </div>

    <h3 className="flex items-center gap-1.5 text-[13px] font-bold"><FileSpreadsheet size={15} className="text-emerald-600" /> CSV 파일로 가져오기</h3>
    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
      열: set(세트 이름), word(원래 표현), paraphrase(바꿔 쓴 표현), meaning(뜻). 세트 칸이 없거나 빈 줄은 지금 보고 있는 세트(전체 화면에서는 파일 이름으로 만든 세트)에 넣어요.
      이미 저장된 쌍은 건너뛰고, 가져오기 전에 무엇이 들어갈지 먼저 보여 줘요.
    </p>
    <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={event => void pickCsv(event.target.files?.[0])} aria-label="패러프레이징 CSV 파일" className="hidden" />
    <button onClick={() => fileRef.current?.click()} disabled={csvBusy} className={`${btn.secondary} mt-2 w-full`}>
      {csvBusy && !csv ? <LoaderCircle size={15} className="animate-spin" /> : <Upload size={15} />} CSV 파일 고르기
    </button>
    {csvNotice && <div className="mt-3"><Notice tone={csvNotice.tone}>{csvNotice.text}</Notice></div>}
    {csv && <CsvPreviewBox preview={csv} busy={csvBusy} onImport={importCsv} onCancel={() => setCsv(null)} />}

    <h3 className="mt-6 flex items-center gap-1.5 border-t border-slate-100 pt-5 text-[13px] font-bold"><ClipboardPaste size={15} className="text-indigo-600" /> 텍스트로 붙여넣기</h3>
    <p className="mb-2 mt-1 text-[11px] leading-relaxed text-slate-400">붙여넣은 쌍은 바로 저장되지 않아요. 아래 목록에서 확인하고 고친 뒤 세트에 저장해요.</p>
    <textarea value={text} onChange={event => setText(event.target.value)} aria-label="패러프레이징 텍스트 입력" spellCheck={false}
      placeholder={'purchase → buy : 사다, 구입하다\nassist -> help (돕다)\ncontact → get in touch with\n: 연락하다'}
      className={`${inputClass} h-[130px] resize-y font-mono text-[13px] leading-6`} />
    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">한 줄에 한 쌍. 화살표(→, -&gt;, =)로 두 표현을 나누고, 뜻은 &apos;:&apos; 뒤나 다음 줄에 적어요. 표에서 복사한 탭 구분도 돼요.</p>
    <button onClick={addText} className={`${btn.secondary} mt-2 w-full`}><ClipboardPaste size={15} /> 목록에 넣기</button>

    {notice && <div className="mt-4"><Notice tone={notice.tone}>{notice.text}</Notice></div>}

    {rows.length > 0 && <div className="mt-5 rounded-xl border border-indigo-100 bg-indigo-50/30 p-3.5 md:p-4">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-[13px] font-bold">저장 전 확인 <span className="text-indigo-600">{rows.length}</span>개</h3>
        <button onClick={() => setRows([])} className={btn.ghost}><Trash2 size={13} /> 모두 지우기</button>
      </div>
      <p className="mb-2 text-[11px] text-slate-500">글자는 바로 고칠 수 있어요. 체크를 끄면 저장하지 않아요.</p>
      <ul className="divide-y divide-indigo-100/70">
        {checked.map(({ row, problem, savedIn, repeated }) => <li key={row.id} className={`py-2 ${!row.include || savedIn !== undefined || repeated ? 'opacity-60' : ''}`}>
          <div className="flex flex-wrap items-center gap-1.5">
            <input type="checkbox" checked={row.include} onChange={event => updateRow(row.id, { include: event.target.checked })} aria-label={`${row.word} 저장`} className="h-4 w-4 shrink-0 accent-indigo-600" />
            <input value={row.word} onChange={event => updateRow(row.id, { word: event.target.value })} aria-label="원래 표현" spellCheck={false} className={`${inputBase} w-[42%] min-w-0 py-1.5 font-semibold sm:w-[150px]`} />
            <ArrowRight size={14} className="shrink-0 text-indigo-400" aria-hidden />
            <input value={row.paraphrase} onChange={event => updateRow(row.id, { paraphrase: event.target.value })} aria-label="바꿔 쓴 표현" spellCheck={false} className={`${inputBase} w-[42%] min-w-0 py-1.5 font-semibold text-indigo-700 sm:w-[150px]`} />
            <input value={row.meaning} onChange={event => updateRow(row.id, { meaning: event.target.value })} aria-label="뜻" placeholder="뜻 (선택)" className={`${inputBase} min-w-[140px] flex-1 py-1.5`} />
            <button onClick={() => setRows(current => current.filter(item => item.id !== row.id))} aria-label={`${row.word} 빼기`} className={btn.danger}><X size={14} /></button>
          </div>
          {(problem || savedIn !== undefined || repeated) && <p className="mt-1 pl-6 text-[11px] font-semibold">
            {problem ? <span className="text-rose-600">{DRAFT_PROBLEM_MESSAGE[problem]}</span>
              : savedIn !== undefined ? <span className="text-amber-700">이미 &apos;{savedIn}&apos; 세트에 있어요</span>
              : <span className="text-amber-700">위 목록에 같은 쌍이 있어요</span>}
          </p>}
        </li>)}
      </ul>
      <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-indigo-100 pt-3">
        <div className="min-w-[180px] flex-1">
          <label htmlFor="paraphrase-target" className="mb-1.5 block text-[11px] font-semibold text-slate-500">저장할 세트</label>
          <select id="paraphrase-target" value={target} onChange={event => setChoice(event.target.value)} className={`${inputClass} font-semibold`}>
            {sets.map(set => <option key={set.id} value={set.id}>{set.name}</option>)}
            <option value={NEW_SET}>＋ 새 세트 만들기…</option>
          </select>
        </div>
        {target === NEW_SET && <input value={nameValue} onChange={event => setNewName(event.target.value)} aria-label="새 세트 이름" placeholder="새 세트 이름"
          className={`${inputBase} min-w-[180px] flex-1 py-2.5`} />}
        <button onClick={save} disabled={!savable.length || saving} className={`${btn.primary} py-2.5`}>
          {saving ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} />} {savable.length}쌍 저장
        </button>
      </div>
    </div>}
  </Card>;
}

/** CSV를 넣기 전 미리보기: 세트별로 들어갈 쌍 수, 건너뛸 쌍, 넣지 못하는 줄 */
function CsvPreviewBox({ preview, busy, onImport, onCancel }: { preview: CsvPreview; busy: boolean; onImport: () => void; onCancel: () => void }) {
  const { plan } = preview;
  return <div className="mt-3 rounded-xl border border-indigo-100 bg-indigo-50/30 p-3.5 md:p-4">
    <p className="truncate text-[11px] font-semibold text-slate-500" title={preview.fileName}>{preview.fileName}{preview.encoding === 'euc-kr' && ' · EUC-KR로 읽었어요'}</p>
    <p className="mt-1 text-sm font-semibold">
      새 쌍 <b className="text-indigo-700">{plan.added}</b>개
      {plan.skipped > 0 && <>, 이미 있는 쌍 <b>{plan.skipped}</b>개 건너뜀</>}
      {plan.issues.length > 0 && <>, 오류 <b className="text-rose-600">{plan.issues.length}</b>줄</>}
    </p>
    {plan.groups.length > 0 && <ul className="mt-2.5 space-y-2">
      {plan.groups.map(group => <li key={group.name} className="text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <FolderIcon size={13} className="shrink-0 text-slate-400" />
          <span className="font-bold text-slate-700">{group.name}</span>
          {group.drafts.length > 0 && <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${group.isNew ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{group.isNew ? '새 세트' : '기존 세트'}</span>}
          <span className="text-slate-500">{group.drafts.length}쌍 추가{group.skipped > 0 && ` · ${group.skipped}쌍 건너뜀`}</span>
        </div>
        {group.drafts.length > 0 && <p className="mt-0.5 truncate pl-5 text-[11px] text-slate-400">
          {group.drafts.slice(0, 3).map(draft => `${draft.word} → ${draft.paraphrase}`).join(', ')}{group.drafts.length > 3 && ' …'}
        </p>}
      </li>)}
    </ul>}
    {plan.issues.length > 0 && <ul className="mt-2.5 max-h-32 overflow-auto rounded-lg bg-white p-2.5 text-[11px] leading-relaxed text-rose-700">
      {plan.issues.slice(0, 50).map(issue => <li key={`${issue.line}-${issue.message}`}>줄 {issue.line}: {issue.message}</li>)}
      {plan.issues.length > 50 && <li>… 외 {plan.issues.length - 50}줄</li>}
    </ul>}
    <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-indigo-100 pt-3">
      <button onClick={onCancel} disabled={busy} className={btn.ghost}>취소</button>
      <button onClick={onImport} disabled={!plan.added || busy} className={btn.primary}>
        {busy ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} />} {plan.added}쌍 가져오기
      </button>
    </div>
  </div>;
}
