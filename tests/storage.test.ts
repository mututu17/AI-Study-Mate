import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/storage/db';
import { createSession } from '@/storage/sessions';
import { getSettings, setSetting } from '@/storage/settings';
import { addWord, addWords, deleteWord, getDueWords, recordAnswer, updateWord } from '@/storage/words';

const F = { newFolderName: '테스트 단어장' };

beforeEach(async () => {
  await Promise.all([db.words.clear(), db.examples.clear(), db.sessions.clear(), db.settings.clear(), db.folders.clear()]);
});

describe('단어 저장', () => {
  it('저장 즉시 기록되고, 같은 단어(대소문자·공백 무시)는 추가되지 않는다', async () => {
    expect((await addWord('Allocate', '할당하다', F)).ok).toBe(true);
    expect(await addWord('  allocate ', '배분하다', F)).toMatchObject({ ok: false, reason: 'duplicate', existingFolder: { name: '테스트 단어장' } });
    expect(await addWord('word', '   ', F)).toEqual({ ok: false, reason: 'empty' });
    expect(await db.words.count()).toBe(1);
  });

  it('일괄 추가는 기존 단어와 목록 안 중복을 건너뛴다', async () => {
    await addWord('allocate', '할당하다', F);
    const result = await addWords([
      { word: 'allocate', meaning: '배분하다' },
      { word: 'budget', meaning: '예산' },
      { word: 'Budget', meaning: '예산2' },
      { word: 'revenue', meaning: '수익' }
    ], F);
    expect(result).toMatchObject({ added: 2, skipped: 2 });
    expect(result.words.map(word => word.word)).toEqual(['budget', 'revenue']);
  });

  it('수정 시 다른 단어와 겹치면 거부, 삭제 시 예문도 삭제', async () => {
    const a = await addWord('allocate', '할당하다', F);
    await addWord('budget', '예산', F);
    if (!a.ok) throw new Error();
    expect(await updateWord(a.word.id, 'Budget', '예산')).toBe('duplicate');
    expect(await updateWord(a.word.id, 'allot', '배정하다')).toBe('ok');
    await db.examples.add({ id: 'e1', wordId: a.word.id, sentence: 's', translation: 't', model: 'm', createdAt: 1 });
    await deleteWord(a.word.id);
    expect(await db.examples.count()).toBe(0);
    expect(await db.words.count()).toBe(1);
  });
});

describe('답 기록', () => {
  it('답마다 단어 통계·복습일과 회차 기록이 갱신된다', async () => {
    const added = await addWord('allocate', '할당하다', F);
    if (!added.ok) throw new Error();
    const session = await createSession();
    const now = new Date('2026-12-04T09:00:00').getTime();
    await recordAnswer(added.word.id, false, session.id, now);
    await recordAnswer(added.word.id, true, session.id, now);
    const word = await db.words.get(added.word.id);
    expect(word).toMatchObject({ studyCount: 2, wrongCount: 1, correctCount: 1, level: 1, nextReviewAt: '2026-12-05' });
    expect(await db.sessions.get(session.id)).toMatchObject({ total: 2, correct: 1, wrongWordIds: [added.word.id] });
    expect((await getDueWords('2026-12-04', false)).length).toBe(0);
    expect((await getDueWords('2026-12-05', false)).map(w => w.word)).toEqual(['allocate']);
  });
});

describe('설정', () => {
  it('기본값과 범위 보정', async () => {
    expect((await getSettings()).questionsPerTest).toBe(20);
    await setSetting('questionsPerTest', 500);
    await setSetting('choices', 1);
    const settings = await getSettings();
    expect(settings.questionsPerTest).toBe(100);
    expect(settings.choices).toBe(3);
  });
});
