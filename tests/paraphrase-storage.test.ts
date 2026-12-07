import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { paraphraseKey } from '@/lib/paraphrase';
import { paraphrasesToCsv, parseParaphraseCsv } from '@/lib/paraphrase-csv';
import { db, VocabDB } from '@/storage/db';
import {
  addParaphrases, applyCsvImport, deleteParaphrase, deleteSet, findSavedPairs, getDueParaphrases, getParaphrases, listSets, nextSetName,
  paraphraseCsvRows, planCsvImport, recordParaphraseAnswer, renameSet, updateParaphrase
} from '@/storage/paraphrases';
import { createSession, studyDays } from '@/storage/sessions';
import { normalizeSettings } from '@/storage/settings';

beforeEach(async () => {
  await Promise.all([db.paraphrases.clear(), db.paraphraseSets.clear(), db.sessions.clear(), db.settings.clear(), db.words.clear(), db.folders.clear()]);
});

const purchase = { word: 'purchase', paraphrase: 'buy', meaning: '사다, 구입하다' };
const relocate = { word: 'relocate', paraphrase: 'move', meaning: '' };

describe('쌍 저장', () => {
  it('새 세트를 만들어 넣고, 방향만 바뀐 같은 쌍과 저장할 수 없는 항목은 건너뛴다', async () => {
    const first = await addParaphrases([
      purchase,
      { word: 'assist', paraphrase: 'help', meaning: '돕다' },
      { word: 'Buy', paraphrase: 'purchase', meaning: '' },
      { word: '구입', paraphrase: 'buy', meaning: '' }
    ], { newSetName: '세트 1' });
    expect(first).toMatchObject({ added: 2, skipped: 1, invalid: 1, set: { name: '세트 1' }, setCreated: true });

    // 저장할 쌍이 없으면 새 세트도 만들지 않는다.
    expect(await addParaphrases([{ word: 'buy', paraphrase: 'purchase', meaning: '' }], { newSetName: '세트 2' }))
      .toMatchObject({ added: 0, skipped: 1, set: null, setCreated: false });
    expect((await listSets()).map(set => set.name)).toEqual(['세트 1']);

    // 같은 이름(대소문자·공백 무시)이면 그 세트에 넣는다. 순서는 넣은 순서 그대로.
    expect(await addParaphrases([{ word: 'reserve', paraphrase: 'book', meaning: '예약하다' }], { newSetName: ' 세트   1 ' }))
      .toMatchObject({ added: 1, setCreated: false, set: { name: '세트 1' } });
    expect((await getParaphrases()).map(pair => pair.word)).toEqual(['purchase', 'assist', 'reserve']);
    expect((await getParaphrases(first.set!.id)).map(pair => pair.paraphrase)).toEqual(['buy', 'help', 'book']);

    await expect(addParaphrases([relocate], { setId: 'missing' })).rejects.toMatchObject({ problem: 'missing' });
    await expect(addParaphrases([relocate], { newSetName: '  ' })).rejects.toMatchObject({ problem: 'empty' });
  });

  it('같은 원래 표현의 다른 패러프레이징(review → go over, review → look over)은 둘 다 저장된다', async () => {
    const result = await addParaphrases([
      { word: 'review', paraphrase: 'go over', meaning: '다시 보다' },
      { word: 'review', paraphrase: 'look over', meaning: '훑어보다' }
    ], { newSetName: '세트' });
    expect(result.added).toBe(2);
  });

  it('이미 저장된 쌍은 어느 세트에 있는지 알려 준다', async () => {
    await addParaphrases([purchase], { newSetName: 'Day 1' });
    const saved = await findSavedPairs([paraphraseKey('BUY', 'purchase'), paraphraseKey('relocate', 'move')]);
    expect([...saved]).toEqual([[paraphraseKey('buy', 'purchase'), 'Day 1']]);
    expect(await findSavedPairs([])).toEqual(new Map());
  });

  it('수정: 다른 쌍과 겹치거나 형식이 틀리면 거부하고, 고치면 중복 키도 바뀐다', async () => {
    const { pairs } = await addParaphrases([purchase, { word: 'assist', paraphrase: 'help', meaning: '' }], { newSetName: '세트' });
    const [buy, help] = pairs;
    expect(await updateParaphrase(help.id, { word: 'buy', paraphrase: 'purchase', meaning: '' })).toBe('duplicate');
    expect(await updateParaphrase(help.id, { word: 'assist', paraphrase: '돕다', meaning: '' })).toBe('not-english');
    expect(await updateParaphrase('missing', relocate)).toBe('missing');
    expect(await updateParaphrase(help.id, { word: ' assist ', paraphrase: 'support', meaning: ': 지원하다' })).toBe('ok');
    expect(await db.paraphrases.get(help.id)).toMatchObject({ word: 'assist', paraphrase: 'support', meaning: '지원하다', pairKey: paraphraseKey('support', 'assist') });
    expect(await updateParaphrase(buy.id, { word: 'purchase', paraphrase: 'buy', meaning: '사다' })).toBe('ok');
    await deleteParaphrase(buy.id);
    expect(await db.paraphrases.count()).toBe(1);
  });
});

describe('세트', () => {
  it('이름 바꾸기는 다른 세트와 겹치면 거부하고, 삭제하면 안의 쌍도 함께 지운다', async () => {
    const a = await addParaphrases([purchase], { newSetName: 'A' });
    const b = await addParaphrases([relocate], { newSetName: 'B' });
    expect(await renameSet(a.set!.id, 'b')).toBe('duplicate');
    expect(await renameSet(a.set!.id, '가'.repeat(31))).toBe('too-long');
    expect(await renameSet(a.set!.id, '토익 Part 7')).toBe('ok');
    expect(await deleteSet(b.set!.id)).toBe(1);
    expect((await listSets()).map(set => set.name)).toEqual(['토익 Part 7']);
    expect((await getParaphrases()).map(pair => pair.word)).toEqual(['purchase']);
  });

  it('새 세트 기본 이름은 아직 없는 번호', async () => {
    expect(nextSetName([])).toBe('패러프레이징 1');
    await addParaphrases([purchase], { newSetName: '패러프레이징 1' });
    await addParaphrases([relocate], { newSetName: '패러프레이징 3' });
    expect(nextSetName(await listSets())).toBe('패러프레이징 2');
  });
});

describe('CSV 가져오기·내보내기', () => {
  const csv = (lines: string[]) => parseParaphraseCsv(['set,word,paraphrase,meaning', ...lines].join('\n'));

  it('세트 이름별로 나눠 넣고, 같은 이름의 세트는 그대로 쓰며, 이미 있는 쌍과 파일 안 중복은 건너뛴다', async () => {
    const mine = await addParaphrases([{ word: 'Buy', paraphrase: 'purchase', meaning: '' }], { newSetName: 'Day 1' });
    const plan = await planCsvImport(csv([
      'day 1,purchase,buy,사다',
      'Day 1,reserve,book,예약하다',
      'Day 2,assist,help,돕다',
      ',relocate,move,이전하다',
      'Day 2,help,assist,',
      `${'가'.repeat(31)},merge,combine,`
    ]), '내 파일');
    expect(plan.groups.map(group => [group.name, group.isNew, group.drafts.map(draft => draft.word), group.skipped])).toEqual([
      ['Day 1', false, ['reserve'], 1],
      ['Day 2', true, ['assist'], 1],
      ['내 파일', true, ['relocate'], 0]
    ]);
    expect(plan).toMatchObject({ added: 3, skipped: 2, issues: [{ line: 7, message: '세트 이름은 30자까지 쓸 수 있어요.' }] });
    // 계획만 세우고 아직 저장하지 않는다.
    expect(await db.paraphrases.count()).toBe(1);

    const result = await applyCsvImport(plan, Date.now() + 1_000);
    expect(result).toMatchObject({ added: 3, skipped: 2, setsCreated: 2 });
    expect(result.sets.map(set => set.name)).toEqual(['Day 1', 'Day 2', '내 파일']);
    expect((await listSets()).map(set => set.name)).toEqual(['Day 1', 'Day 2', '내 파일']);
    expect((await getParaphrases(mine.set!.id)).map(pair => pair.word)).toEqual(['Buy', 'reserve']);
  });

  it('계획 뒤 다른 탭에서 같은 쌍이 들어오면 건너뛰고, 넣을 쌍이 없는 세트는 만들지 않는다', async () => {
    const plan = await planCsvImport(csv(['New,purchase,buy,사다']), '기본');
    await addParaphrases([purchase], { newSetName: 'Other' });
    expect(await applyCsvImport(plan)).toMatchObject({ added: 0, skipped: 1, sets: [], setsCreated: 0 });
    expect((await listSets()).map(set => set.name)).toEqual(['Other']);
  });

  it('가져온 파일을 다시 내보내면 같은 내용이다(세트 순서 → 추가한 순서). 세트 하나만 내보낼 수도 있다', async () => {
    const records = [
      { set: 'A', word: 'purchase', paraphrase: 'buy', meaning: '사다, 구입하다' },
      { set: 'A', word: 'reserve', paraphrase: 'book', meaning: '' },
      { set: 'B', word: 'assist', paraphrase: 'help', meaning: '돕다, "거들다"' }
    ];
    await applyCsvImport(await planCsvImport(parseParaphraseCsv(paraphrasesToCsv(records)), '기본'), 1_000);
    expect(await paraphraseCsvRows()).toEqual(records);
    const [a] = await listSets();
    expect((await paraphraseCsvRows(a.id)).map(row => row.word)).toEqual(['purchase', 'reserve']);
  });
});

describe('퀴즈 기록', () => {
  it('답마다 쌍의 통계·복습일과 회차 기록이 갱신되고, 연속 학습일에도 들어간다', async () => {
    const day1 = await addParaphrases([purchase], { newSetName: 'Day 1' });
    await addParaphrases([relocate], { newSetName: 'Day 2' });
    const session = await createSession('paraphrase');
    expect(session.kind).toBe('paraphrase');
    const pairId = day1.pairs[0].id;
    const now = new Date('2026-12-07T09:00:00').getTime();
    await recordParaphraseAnswer(pairId, false, session.id, now);
    await recordParaphraseAnswer(pairId, true, session.id, now);
    expect(await db.paraphrases.get(pairId)).toMatchObject({ studyCount: 2, wrongCount: 1, correctCount: 1, level: 1, nextReviewAt: '2026-12-08' });
    const saved = await db.sessions.get(session.id);
    expect(saved).toMatchObject({ kind: 'paraphrase', total: 2, correct: 1, wrongWordIds: [pairId] });
    expect(studyDays([saved!])).toEqual(['2026-12-07']);

    expect(await getDueParaphrases('2026-12-07')).toEqual([]);
    expect((await getDueParaphrases('2026-12-08')).map(pair => pair.word)).toEqual(['purchase']);
    expect((await getDueParaphrases('2026-12-08', day1.set!.id)).map(pair => pair.word)).toEqual(['purchase']);
    const other = (await listSets()).find(set => set.name === 'Day 2')!;
    expect(await getDueParaphrases('2026-12-08', other.id)).toEqual([]);

    // 지워진 쌍에 답해도 회차 기록은 남는다.
    await deleteParaphrase(pairId);
    await recordParaphraseAnswer(pairId, true, session.id, now);
    expect((await db.sessions.get(session.id))?.total).toBe(3);
  });

  it('단어 테스트 회차는 kind가 word', async () => {
    expect((await createSession()).kind).toBe('word');
  });

  it('퀴즈 방향 설정은 알 수 없는 값이면 기본값', () => {
    expect(normalizeSettings({}).paraphraseDirection).toBe('forward');
    expect(normalizeSettings({ paraphraseDirection: 'mixed' }).paraphraseDirection).toBe('mixed');
    expect(normalizeSettings({ paraphraseDirection: 'sideways' }).paraphraseDirection).toBe('forward');
  });
});

describe('스키마 3으로 옮기기', () => {
  it('v2 저장소를 열면 단어·단어장은 그대로이고 빈 패러프레이징 저장소가 생긴다', async () => {
    const name = `migration-v3-${Date.now()}`;
    const v2 = new Dexie(name);
    v2.version(1).stores({ words: 'id, &wordKey, source, createdAt, nextReviewAt', examples: 'id, wordId, createdAt', sessions: 'id, startedAt', settings: 'key' });
    v2.version(2).stores({ words: 'id, &wordKey, source, createdAt, nextReviewAt, folderId', folders: 'id, &nameKey, createdAt' });
    await v2.table('folders').add({ id: 'f1', name: 'Day 1', nameKey: 'day 1', createdAt: 1 });
    await v2.table('words').add({ id: 'w1', word: 'invoice', wordKey: 'invoice', meaning: '청구서', source: 'user', createdAt: 1, studyCount: 3, wrongCount: 1, correctCount: 2, lastStudiedAt: 5, nextReviewAt: '2026-12-08', level: 2, folderId: 'f1' });
    v2.close();

    const v3 = new VocabDB(name);
    expect(v3.verno).toBe(3);
    expect(await v3.words.get('w1')).toMatchObject({ word: 'invoice', studyCount: 3, folderId: 'f1' });
    expect((await v3.folders.toArray()).map(folder => folder.name)).toEqual(['Day 1']);
    expect(await v3.paraphrases.count()).toBe(0);
    expect(await v3.paraphraseSets.count()).toBe(0);
    v3.close();
    await Dexie.delete(name);
  });
});
