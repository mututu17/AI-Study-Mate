import { uuid } from '@/lib/id';
import { db, folderNameKey, type Folder } from './db';

/** 단어장 이름 최대 글자 수 */
export const MAX_FOLDER_NAME = 30;

export const cleanFolderName = (name: string) => name.replace(/\s+/g, ' ').trim();

export type FolderNameProblem = 'empty' | 'too-long' | 'duplicate';

export const FOLDER_NAME_MESSAGE: Record<FolderNameProblem, string> = {
  empty: '단어장 이름을 입력해 주세요.',
  'too-long': `단어장 이름은 ${MAX_FOLDER_NAME}자까지 쓸 수 있어요.`,
  duplicate: '같은 이름의 단어장이 이미 있어요.'
};

/** 단어를 넣을 곳: 기존 단어장, 또는 이 이름으로 새로 만들 단어장 */
export type FolderTarget = { folderId: string } | { newFolderName: string };

export class FolderError extends Error {
  constructor(public problem: FolderNameProblem | 'missing') {
    super(problem === 'missing' ? '단어장을 찾을 수 없어요. 다른 단어장을 골라 주세요.' : FOLDER_NAME_MESSAGE[problem]);
    this.name = 'FolderError';
  }
}

function checkName(name: string): FolderNameProblem | null {
  const clean = cleanFolderName(name);
  if (!clean) return 'empty';
  if (clean.length > MAX_FOLDER_NAME) return 'too-long';
  return null;
}

export const listFolders = () => db.folders.orderBy('createdAt').toArray();

/** 단어장을 새로 만든다. 같은 이름이 있으면 실패한다. */
export async function createFolder(name: string, createdAt = Date.now()): Promise<{ ok: true; folder: Folder } | { ok: false; problem: FolderNameProblem }> {
  const problem = checkName(name);
  if (problem) return { ok: false, problem };
  const clean = cleanFolderName(name);
  return db.transaction('rw', db.folders, async () => {
    if (await db.folders.where('nameKey').equals(folderNameKey(clean)).count()) return { ok: false, problem: 'duplicate' } as const;
    const folder: Folder = { id: uuid(), name: clean, nameKey: folderNameKey(clean), createdAt };
    await db.folders.add(folder);
    return { ok: true, folder } as const;
  });
}

/**
 * 단어를 넣을 단어장을 정한다. 트랜잭션(db.folders 포함) 안에서 부른다.
 * 새 이름이 기존 단어장과 같으면 그 단어장을 쓴다.
 */
export async function resolveFolder(target: FolderTarget): Promise<{ folder: Folder; created: boolean }> {
  if ('folderId' in target) {
    const folder = await db.folders.get(target.folderId);
    if (!folder) throw new FolderError('missing');
    return { folder, created: false };
  }
  const problem = checkName(target.newFolderName);
  if (problem) throw new FolderError(problem);
  const name = cleanFolderName(target.newFolderName);
  const existing = await db.folders.where('nameKey').equals(folderNameKey(name)).first();
  if (existing) return { folder: existing, created: false };
  const folder: Folder = { id: uuid(), name, nameKey: folderNameKey(name), createdAt: Date.now() };
  await db.folders.add(folder);
  return { folder, created: true };
}

export async function renameFolder(id: string, name: string): Promise<'ok' | FolderNameProblem | 'missing'> {
  const problem = checkName(name);
  if (problem) return problem;
  const clean = cleanFolderName(name);
  return db.transaction('rw', db.folders, async () => {
    if (!(await db.folders.get(id))) return 'missing' as const;
    const other = await db.folders.where('nameKey').equals(folderNameKey(clean)).first();
    if (other && other.id !== id) return 'duplicate' as const;
    await db.folders.update(id, { name: clean, nameKey: folderNameKey(clean) });
    return 'ok' as const;
  });
}

/** 단어장과 그 안의 단어·예문을 함께 지운다. 지운 단어 수를 돌려준다. */
export async function deleteFolder(id: string): Promise<number> {
  return db.transaction('rw', db.folders, db.words, db.examples, async () => {
    const wordIds = (await db.words.where('folderId').equals(id).primaryKeys()) as string[];
    if (wordIds.length) {
      await db.examples.where('wordId').anyOf(wordIds).delete();
      await db.words.bulkDelete(wordIds);
    }
    await db.folders.delete(id);
    return wordIds.length;
  });
}

/** 단어들을 다른 단어장으로 옮긴다(새 단어장도 가능). 옮긴 단어 수와 도착 단어장을 돌려준다. */
export async function moveWords(wordIds: string[], target: FolderTarget): Promise<{ moved: number; folder: Folder }> {
  return db.transaction('rw', db.folders, db.words, async () => {
    const { folder } = await resolveFolder(target);
    const words = (await db.words.bulkGet(wordIds)).filter(word => word && word.folderId !== folder.id);
    await Promise.all(words.map(word => db.words.update(word!.id, { folderId: folder.id })));
    return { moved: words.length, folder };
  });
}
