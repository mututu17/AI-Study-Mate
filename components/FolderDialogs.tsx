'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { Folder as FolderIcon, FolderPlus, LoaderCircle, Pencil } from 'lucide-react';
import { folderNameKey, type Folder } from '@/storage/db';
import { FOLDER_NAME_MESSAGE, MAX_FOLDER_NAME, cleanFolderName, createFolder, renameFolder, type FolderTarget } from '@/storage/folders';
import { Dialog, btn, inputClass } from './ui';

/** 새 단어장 이름 검사 (중복은 문제로 보지 않는다: 같은 이름이면 그 단어장을 쓴다) */
export function checkNewFolderName(name: string): string | null {
  const clean = cleanFolderName(name);
  if (!clean) return FOLDER_NAME_MESSAGE.empty;
  if (clean.length > MAX_FOLDER_NAME) return FOLDER_NAME_MESSAGE['too-long'];
  return null;
}

export const NEW_FOLDER = 'new';

/** 기존 단어장 목록(라디오) + 맨 아래 "새 단어장" 항목. 고른 곳을 FolderTarget으로 돌려준다. */
export function FolderPickerDialog({ title, description, folders, counts, initial, confirmLabel, onConfirm, onClose }: {
  title: string;
  description?: ReactNode;
  folders: Folder[];
  counts?: Map<string, number>;
  /** 처음 골라 둘 항목: 단어장 id 또는 NEW_FOLDER */
  initial: string;
  confirmLabel: string;
  /** 오류 문구를 돌려주면 대화상자에 보여 준다 */
  onConfirm: (target: FolderTarget) => Promise<string | void> | string | void;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState(folders.some(folder => folder.id === initial) ? initial : NEW_FOLDER);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sameName = choice === NEW_FOLDER && cleanFolderName(name) ? folders.find(folder => folder.nameKey === folderNameKey(name)) : undefined;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    let target: FolderTarget;
    if (choice === NEW_FOLDER) {
      const problem = checkNewFolderName(name);
      if (problem) { setError(problem); return; }
      target = { newFolderName: name };
    } else {
      target = { folderId: choice };
    }
    setBusy(true);
    try {
      const message = await onConfirm(target);
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  };

  return <Dialog title={title} icon={<FolderIcon size={18} className="text-indigo-600" />} onClose={onClose}>
    <form onSubmit={submit}>
      {description && <p className="-mt-2 mb-4 text-xs leading-relaxed text-slate-500">{description}</p>}
      <fieldset>
        <legend className="sr-only">단어장 고르기</legend>
        {folders.length > 0 && <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
          {folders.map(folder => <label key={folder.id} className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm ${choice === folder.id ? 'border-indigo-300 bg-indigo-50/60' : 'border-slate-200 hover:bg-slate-50'}`}>
            <input type="radio" name="folder-choice" checked={choice === folder.id} onChange={() => { setChoice(folder.id); setError(''); }} className="accent-indigo-600" />
            <FolderIcon size={15} className="shrink-0 text-indigo-400" />
            <span className="min-w-0 flex-1 truncate font-semibold text-slate-700">{folder.name}</span>
            {counts && <span className="shrink-0 text-[11px] text-slate-400">{counts.get(folder.id) ?? 0}개</span>}
          </label>)}
        </div>}
        <label className={`mt-1 flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm ${choice === NEW_FOLDER ? 'border-indigo-300 bg-indigo-50/60' : 'border-dashed border-slate-300 hover:bg-slate-50'}`}>
          <input type="radio" name="folder-choice" checked={choice === NEW_FOLDER} onChange={() => { setChoice(NEW_FOLDER); setError(''); }} className="accent-indigo-600" />
          <FolderPlus size={15} className="shrink-0 text-indigo-500" />
          <span className="font-semibold text-indigo-700">새 단어장 만들기</span>
        </label>
      </fieldset>
      {choice === NEW_FOLDER && <div className="mt-2">
        <input value={name} onChange={event => { setName(event.target.value); setError(''); }} data-autofocus maxLength={MAX_FOLDER_NAME + 10}
          placeholder="새 단어장 이름 (예: 토익 Day 1)" aria-label="새 단어장 이름" className={inputClass} />
        {sameName && <p className="mt-1.5 text-[11px] text-slate-500">같은 이름의 단어장이 있어서 기존 &apos;{sameName.name}&apos; 단어장에 넣어요.</p>}
      </div>}
      {error && <p role="alert" className="mt-2 text-xs font-medium text-rose-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btn.ghost}>취소</button>
        <button type="submit" disabled={busy} className={btn.primary}>{busy && <LoaderCircle size={14} className="animate-spin" />}{confirmLabel}</button>
      </div>
    </form>
  </Dialog>;
}

/** 새 단어장 만들기 / 이름 바꾸기 */
export function FolderNameDialog({ folder, onDone, onClose }: { folder?: Folder; onDone: (folder: Folder) => void; onClose: () => void }) {
  const [name, setName] = useState(folder?.name ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      if (folder) {
        const result = await renameFolder(folder.id, name);
        if (result === 'ok') onDone({ ...folder, name: cleanFolderName(name), nameKey: folderNameKey(name) });
        else setError(result === 'missing' ? '단어장을 찾을 수 없어요.' : FOLDER_NAME_MESSAGE[result]);
      } else {
        const result = await createFolder(name);
        if (result.ok) onDone(result.folder);
        else setError(FOLDER_NAME_MESSAGE[result.problem]);
      }
    } finally {
      setBusy(false);
    }
  };

  return <Dialog title={folder ? '단어장 이름 바꾸기' : '새 단어장 만들기'} icon={folder ? <Pencil size={17} className="text-indigo-600" /> : <FolderPlus size={18} className="text-indigo-600" />} onClose={onClose} width={400}>
    <form onSubmit={submit}>
      <input value={name} onChange={event => { setName(event.target.value); setError(''); }} data-autofocus maxLength={MAX_FOLDER_NAME + 10}
        placeholder="단어장 이름 (예: 토익 Day 1)" aria-label="단어장 이름" className={inputClass} />
      <p className="mt-1.5 text-[11px] text-slate-400">{MAX_FOLDER_NAME}자까지 쓸 수 있어요.</p>
      {error && <p role="alert" className="mt-2 text-xs font-medium text-rose-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btn.ghost}>취소</button>
        <button type="submit" disabled={busy} className={btn.primary}>{busy && <LoaderCircle size={14} className="animate-spin" />}{folder ? '바꾸기' : '만들기'}</button>
      </div>
    </form>
  </Dialog>;
}
