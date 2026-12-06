import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyImport, parseCsvBackup, previewImport } from '@/lib/backup';
import { db, DEFAULT_FOLDER_NAME, VocabDB } from '@/storage/db';
import { createFolder, deleteFolder, listFolders, moveWords, renameFolder } from '@/storage/folders';
import { createSession } from '@/storage/sessions';
import { addWord, addWords, getDueWords, getTestableWords, recordAnswer } from '@/storage/words';

beforeEach(async () => {
  await Promise.all([db.words.clear(), db.examples.clear(), db.sessions.clear(), db.settings.clear(), db.folders.clear()]);
});

const folderOf = async (word: string) => {
  const record = await db.words.where('wordKey').equals(word).first();
  return record ? (await db.folders.get(record.folderId))?.name : undefined;
};

describe('단어장 만들기·이름 바꾸기·삭제', () => {
  it('이름은 공백을 정리해 저장하고, 빈 이름·30자 초과·같은 이름(대소문자·공백 무시)은 거부한다', async () => {
    const made = await createFolder('  토익   Day 1 ');
    expect(made).toMatchObject({ ok: true, folder: { name: '토익 Day 1' } });
    expect(await createFolder('토익 day 1')).toEqual({ ok: false, problem: 'duplicate' });
    expect(await createFolder('   ')).toEqual({ ok: false, problem: 'empty' });
    expect(await createFolder('가'.repeat(31))).toEqual({ ok: false, problem: 'too-long' });
    expect((await createFolder('가'.repeat(30))).ok).toBe(true);
    expect(await db.folders.count()).toBe(2);
  });

  it('목록은 만든 순서대로', async () => {
    await createFolder('나중', 200);
    await createFolder('먼저', 100);
    expect((await listFolders()).map(folder => folder.name)).toEqual(['먼저', '나중']);
  });

  it('이름 바꾸기: 다른 단어장과 겹치면 거부, 자기 이름의 대소문자만 바꾸는 것은 허용', async () => {
    const a = await createFolder('Day 1');
    await createFolder('Day 2');
    if (!a.ok) throw new Error();
    expect(await renameFolder(a.folder.id, 'day 2')).toBe('duplicate');
    expect(await renameFolder(a.folder.id, 'DAY 1')).toBe('ok');
    expect(await renameFolder(a.folder.id, '')).toBe('empty');
    expect(await renameFolder('없는 id', '새 이름')).toBe('missing');
    expect((await db.folders.get(a.folder.id))?.name).toBe('DAY 1');
  });

  it('삭제하면 그 단어장의 단어와 예문만 함께 지워진다', async () => {
    const keep = await addWord('budget', '예산', { newFolderName: '남길 단어장' });
    const gone = await addWord('allocate', '할당하다', { newFolderName: '지울 단어장' });
    if (!keep.ok || !gone.ok) throw new Error();
    await db.examples.bulkAdd([
      { id: 'e1', wordId: gone.word.id, sentence: 'a', translation: 'ㄱ', model: 'm', createdAt: 1 },
      { id: 'e2', wordId: keep.word.id, sentence: 'b', translation: 'ㄴ', model: 'm', createdAt: 2 }
    ]);
    expect(await deleteFolder(gone.folder.id)).toBe(1);
    expect((await db.words.toArray()).map(word => word.word)).toEqual(['budget']);
    expect((await db.examples.toArray()).map(example => example.id)).toEqual(['e2']);
    expect((await listFolders()).map(folder => folder.name)).toEqual(['남길 단어장']);
  });
});

describe('단어 넣기·옮기기', () => {
  it('개별 추가: 새 단어장 이름을 고르면 단어장을 만들고, 같은 이름이 있으면 그 단어장에 넣는다', async () => {
    const first = await addWord('allocate', '할당하다', { newFolderName: '내 단어장' });
    expect(first).toMatchObject({ ok: true, folder: { name: '내 단어장' }, folderCreated: true });
    const second = await addWord('budget', '예산', { newFolderName: ' 내   단어장 ' });
    expect(second).toMatchObject({ ok: true, folder: { name: '내 단어장' }, folderCreated: false });
    if (!first.ok) throw new Error();
    expect(await addWord('revenue', '수익', { folderId: first.folder.id })).toMatchObject({ ok: true, folderCreated: false });
    expect(await db.folders.count()).toBe(1);
    expect(await db.words.where('folderId').equals(first.folder.id).count()).toBe(3);
  });

  it('개별 추가: 이미 있는 단어면 새 단어장을 만들지 않고, 그 단어가 있는 단어장을 알려 준다', async () => {
    await addWord('allocate', '할당하다', { newFolderName: 'Day 1' });
    expect(await addWord('Allocate', '배분하다', { newFolderName: 'Day 2' })).toMatchObject({ ok: false, reason: 'duplicate', existingFolder: { name: 'Day 1' } });
    expect((await listFolders()).map(folder => folder.name)).toEqual(['Day 1']);
  });

  it('개별 추가: 없는 단어장을 고르거나 새 이름이 비어 있으면 저장하지 않는다', async () => {
    await expect(addWord('allocate', '할당하다', { folderId: 'missing' })).rejects.toMatchObject({ problem: 'missing' });
    await expect(addWord('allocate', '할당하다', { newFolderName: '  ' })).rejects.toMatchObject({ problem: 'empty' });
    expect(await db.words.count()).toBe(0);
  });

  it('일괄 추가: 추가된 단어가 없으면 새 단어장도 만들지 않는다', async () => {
    await addWord('allocate', '할당하다', { newFolderName: 'Day 1' });
    expect(await addWords([{ word: 'allocate', meaning: '배분하다' }], { newFolderName: 'Day 2' })).toMatchObject({ added: 0, skipped: 1, folder: null, folderCreated: false });
    expect(await addWords([{ word: 'budget', meaning: '예산' }, { word: 'revenue', meaning: '수익' }], { newFolderName: 'Day 2' }))
      .toMatchObject({ added: 2, folder: { name: 'Day 2' }, folderCreated: true });
    expect((await listFolders()).map(folder => folder.name)).toEqual(['Day 1', 'Day 2']);
  });

  it('옮기기: 기존 단어장이나 새 단어장으로 옮기고, 학습 기록은 그대로 둔다', async () => {
    const a = await addWord('allocate', '할당하다', { newFolderName: 'Day 1' });
    const b = await addWord('budget', '예산', { newFolderName: 'Day 1' });
    const c = await addWord('revenue', '수익', { newFolderName: 'Day 2' });
    if (!a.ok || !b.ok || !c.ok) throw new Error();
    const session = await createSession();
    await recordAnswer(a.word.id, true, session.id);

    expect(await moveWords([a.word.id, c.word.id], { folderId: c.folder.id })).toMatchObject({ moved: 1, folder: { name: 'Day 2' } });
    expect(await folderOf('allocate')).toBe('Day 2');
    expect((await db.words.get(a.word.id))?.studyCount).toBe(1);

    expect(await moveWords([b.word.id, c.word.id], { newFolderName: '헷갈리는 단어' })).toMatchObject({ moved: 2, folder: { name: '헷갈리는 단어' } });
    expect(await folderOf('budget')).toBe('헷갈리는 단어');
    expect(await folderOf('revenue')).toBe('헷갈리는 단어');
    await expect(moveWords([a.word.id], { folderId: 'missing' })).rejects.toMatchObject({ problem: 'missing' });
    expect(await folderOf('allocate')).toBe('Day 2');
  });
});

describe('단어장 범위 테스트', () => {
  it('출제 대상과 오늘 복습할 단어를 단어장 안에서만 고른다', async () => {
    const a = await addWord('allocate', '할당하다', { newFolderName: 'Day 1' });
    const b = await addWord('budget', '예산', { newFolderName: 'Day 1' });
    const c = await addWord('revenue', '수익', { newFolderName: 'Day 2' });
    if (!a.ok || !b.ok || !c.ok) throw new Error();
    const session = await createSession();
    const past = new Date('2026-11-01T09:00:00').getTime();
    await recordAnswer(a.word.id, false, session.id, past);
    await recordAnswer(c.word.id, false, session.id, past);

    expect((await getTestableWords(true, a.folder.id)).map(word => word.word).sort()).toEqual(['allocate', 'budget']);
    expect((await getTestableWords(true, c.folder.id)).map(word => word.word)).toEqual(['revenue']);
    expect(await getTestableWords(true, null)).toHaveLength(3);
    expect((await getDueWords('2026-12-06', true, a.folder.id)).map(word => word.word)).toEqual(['allocate']);
    expect((await getDueWords('2026-12-06', true, null)).map(word => word.word).sort()).toEqual(['allocate', 'revenue']);
  });
});

describe('예전 데이터 옮기기', () => {
  it('v1 저장소를 열면 기존 단어가 모두 기본 단어장으로 들어간다', async () => {
    const name = `migration-${Date.now()}`;
    const v1 = new Dexie(name);
    v1.version(1).stores({ words: 'id, &wordKey, source, createdAt, nextReviewAt', examples: 'id, wordId, createdAt', sessions: 'id, startedAt', settings: 'key' });
    await v1.table('words').bulkAdd([
      { id: 'w1', word: 'allocate', wordKey: 'allocate', meaning: '할당하다', source: 'user', createdAt: 1, studyCount: 2, wrongCount: 1, correctCount: 1, lastStudiedAt: 5, nextReviewAt: '2026-12-08', level: 1 },
      { id: 'w2', word: 'budget', wordKey: 'budget', meaning: '예산', source: 'user', createdAt: 2, studyCount: 0, wrongCount: 0, correctCount: 0, lastStudiedAt: null, nextReviewAt: null, level: 0 }
    ]);
    v1.close();

    const v2 = new VocabDB(name);
    const folders = await v2.folders.toArray();
    expect(folders.map(folder => folder.name)).toEqual([DEFAULT_FOLDER_NAME]);
    const words = await v2.words.where('folderId').equals(folders[0].id).toArray();
    expect(words.map(word => [word.word, word.studyCount, word.nextReviewAt])).toEqual([['allocate', 2, '2026-12-08'], ['budget', 0, null]]);
    v2.close();
    await Dexie.delete(name);
  });

  it('v1 저장소가 비어 있으면 빈 기본 단어장을 만들지 않는다', async () => {
    const name = `migration-empty-${Date.now()}`;
    const v1 = new Dexie(name);
    v1.version(1).stores({ words: 'id, &wordKey, source, createdAt, nextReviewAt', examples: 'id, wordId, createdAt', sessions: 'id, startedAt', settings: 'key' });
    await v1.open();
    v1.close();
    const v2 = new VocabDB(name);
    expect(await v2.folders.count()).toBe(0);
    v2.close();
    await Dexie.delete(name);
  });

  it('단어장 칸이 없는 예전 백업(v1)과 단순 목록은 기본 단어장으로 들어간다', async () => {
    await addWord('allocate', '할당하다', { newFolderName: 'Day 1' });
    const v1 = parseCsvBackup('schema_version,word,meaning,source,study_count,wrong_count,level,next_review_at,last_studied_at,created_at,examples_json\n' +
      '1,allocate,할당하다,user,1,0,1,2026-12-08,2026-12-04,2026-11-20,[]\n1,budget,예산,user,0,0,0,,,,[]\n');
    expect(v1.issues).toEqual([]);
    expect(await previewImport(v1)).toEqual({ newCount: 1, existingCount: 1, issueCount: 0, newFolders: [DEFAULT_FOLDER_NAME] });
    expect(await applyImport(v1, 'merge')).toMatchObject({ added: 1, merged: 1, foldersAdded: 1 });
    expect(await folderOf('allocate')).toBe('Day 1');
    expect(await folderOf('budget')).toBe(DEFAULT_FOLDER_NAME);

    await applyImport(parseCsvBackup('revenue,수익\n'), 'merge');
    expect(await folderOf('revenue')).toBe(DEFAULT_FOLDER_NAME);
    expect(await db.folders.count()).toBe(2);
  });

  it('v2 백업의 단어장 이름을 따라 넣고, 덮어쓰기는 기존 단어장을 지운다', async () => {
    await addWord('allocate', '할당하다', { newFolderName: 'Old' });
    const v2 = parseCsvBackup('schema_version,word,meaning,folder,source,study_count,wrong_count,level,next_review_at,last_studied_at,created_at,examples_json\n' +
      '2,budget,예산,Day 3,user,0,0,0,,,,[]\n2,revenue,수익,,user,0,0,0,,,,[]\n');
    expect(v2.issues).toEqual([]);
    await applyImport(v2, 'overwrite');
    expect((await listFolders()).map(folder => folder.name)).toEqual(['Day 3', DEFAULT_FOLDER_NAME]);
    expect(await folderOf('budget')).toBe('Day 3');
    expect(await folderOf('revenue')).toBe(DEFAULT_FOLDER_NAME);
    expect(await folderOf('allocate')).toBeUndefined();
  });
});
