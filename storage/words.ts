import { uuid } from '@/lib/id';
import { applyAnswer } from '@/lib/srs';
import { db, type Folder, type Word, type WordSource } from './db';
import { resolveFolder, type FolderTarget } from './folders';

/** 같은 단어 판정: 소문자·앞뒤 공백 제거 */
export const normalizeWord = (word: string) => word.trim().toLowerCase();

const cleanText = (text: string) => text.replace(/\s+/g, ' ').trim();

export function createWord(word: string, meaning: string, folderId: string, source: WordSource = 'user', createdAt = Date.now()): Word {
  const cleanWord = cleanText(word);
  return {
    id: uuid(),
    word: cleanWord,
    wordKey: normalizeWord(cleanWord),
    meaning: cleanText(meaning),
    source,
    createdAt,
    studyCount: 0,
    wrongCount: 0,
    correctCount: 0,
    lastStudiedAt: null,
    nextReviewAt: null,
    level: 0,
    folderId
  };
}

export type AddResult =
  | { ok: true; word: Word; folder: Folder; folderCreated: boolean }
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'duplicate'; existingFolder: Folder | undefined };

/**
 * 단어 하나를 단어장에 추가한다. 단어는 모든 단어장을 통틀어 한 번만 있을 수 있다.
 * 새 단어장을 고른 경우, 단어가 실제로 저장될 때만 단어장을 만든다.
 */
export async function addWord(word: string, meaning: string, target: FolderTarget): Promise<AddResult> {
  if (!cleanText(word) || !cleanText(meaning)) return { ok: false, reason: 'empty' };
  return db.transaction('rw', db.words, db.folders, async () => {
    const duplicate = await db.words.where('wordKey').equals(normalizeWord(cleanText(word))).first();
    if (duplicate) return { ok: false, reason: 'duplicate', existingFolder: await db.folders.get(duplicate.folderId) } as const;
    const { folder, created } = await resolveFolder(target);
    const record = createWord(word, meaning, folder.id);
    await db.words.add(record);
    return { ok: true, word: record, folder, folderCreated: created } as const;
  });
}

export interface AddWordsResult {
  added: number;
  skipped: number;
  words: Word[];
  /** 단어를 넣은 단어장 (추가한 단어가 없으면 null) */
  folder: Folder | null;
  folderCreated: boolean;
}

/**
 * 여러 단어를 한 단어장에 한 번에 추가한다. 이미 있는 단어와 목록 안의 중복은 건너뛴다.
 * 새 단어장을 고른 경우, 추가할 단어가 하나라도 있을 때만 단어장을 만든다.
 */
export async function addWords(pairs: { word: string; meaning: string }[], target: FolderTarget): Promise<AddWordsResult> {
  return db.transaction('rw', db.words, db.folders, async () => {
    const existing = new Set((await db.words.orderBy('wordKey').keys()) as string[]);
    const now = Date.now();
    const records: Word[] = [];
    let skipped = 0;
    pairs.forEach((pair, index) => {
      const record = createWord(pair.word, pair.meaning, '', 'user', now + index);
      if (!record.word || !record.meaning) return;
      if (existing.has(record.wordKey)) { skipped += 1; return; }
      existing.add(record.wordKey);
      records.push(record);
    });
    if (!records.length) return { added: 0, skipped, words: [], folder: null, folderCreated: false };
    const { folder, created } = await resolveFolder(target);
    for (const record of records) record.folderId = folder.id;
    await db.words.bulkAdd(records);
    return { added: records.length, skipped, words: records, folder, folderCreated: created };
  });
}

export async function updateWord(id: string, word: string, meaning: string): Promise<'ok' | 'empty' | 'duplicate'> {
  const cleanWord = cleanText(word);
  const cleanMeaning = cleanText(meaning);
  if (!cleanWord || !cleanMeaning) return 'empty';
  const wordKey = normalizeWord(cleanWord);
  return db.transaction('rw', db.words, async () => {
    const other = await db.words.where('wordKey').equals(wordKey).first();
    if (other && other.id !== id) return 'duplicate' as const;
    await db.words.update(id, { word: cleanWord, wordKey, meaning: cleanMeaning });
    return 'ok' as const;
  });
}

/** 단어와 그 단어의 예문을 함께 삭제한다. */
export async function deleteWord(id: string): Promise<void> {
  await db.transaction('rw', db.words, db.examples, async () => {
    await db.examples.where('wordId').equals(id).delete();
    await db.words.delete(id);
  });
}

/** 출제 범위: 특정 단어장 id, 또는 null이면 모든 단어장 */
export type Scope = string | null;

const inScope = (word: Word, scope: Scope) => scope === null || word.folderId === scope;

/** 테스트 출제 대상 단어 (기본 토익 단어 사용을 끄면 토익 단어 제외) */
export async function getTestableWords(includeToeic: boolean, scope: Scope = null): Promise<Word[]> {
  const words = scope === null ? await db.words.toArray() : await db.words.where('folderId').equals(scope).toArray();
  return includeToeic ? words : words.filter(word => word.source !== 'toeic');
}

/** 오늘 복습할 단어: 학습 이력이 있고 nextReviewAt ≤ 오늘. 사용자 추가 단어가 먼저 온다. */
export async function getDueWords(today: string, includeToeic: boolean, scope: Scope = null): Promise<Word[]> {
  const due = await db.words
    .where('nextReviewAt').belowOrEqual(today)
    .filter(word => word.studyCount > 0 && (includeToeic || word.source !== 'toeic') && inScope(word, scope))
    .toArray();
  return due.sort((a, b) => Number(a.source === 'toeic') - Number(b.source === 'toeic') || (a.nextReviewAt ?? '').localeCompare(b.nextReviewAt ?? ''));
}

/**
 * 테스트 답 하나를 즉시 저장한다(중간에 창을 닫아도 기록이 남는다).
 * 단어 통계·복습 일정과 회차 기록을 한 트랜잭션으로 갱신한다.
 */
export async function recordAnswer(wordId: string, correct: boolean, sessionId: string, now = Date.now()): Promise<void> {
  await db.transaction('rw', db.words, db.sessions, async () => {
    const word = await db.words.get(wordId);
    if (word) await db.words.update(wordId, applyAnswer(word, correct, now));
    const session = await db.sessions.get(sessionId);
    if (session) {
      await db.sessions.update(sessionId, {
        total: session.total + 1,
        correct: session.correct + (correct ? 1 : 0),
        wrongWordIds: correct || session.wrongWordIds.includes(wordId) ? session.wrongWordIds : [...session.wrongWordIds, wordId],
        endedAt: now
      });
    }
  });
}
