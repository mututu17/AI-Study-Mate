import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFDict, PDFName } from 'pdf-lib';
import { BACKUP_VERSION, applyImport, buildPayload, collectBackup, parseCsvBackup, parsePayload, previewImport, recordsToCsv } from '@/lib/backup';
import { UTF8_BOM, decodeText, parseCsv, toCsv } from '@/lib/csv';
import { buildPdf, readPdfPayload } from '@/lib/pdf';
import { db, SCHEMA_VERSION, type Word } from '@/storage/db';
import { createFolder } from '@/storage/folders';
import { createSession } from '@/storage/sessions';
import { addWord, recordAnswer } from '@/storage/words';

const F = { newFolderName: '테스트 단어장' };
const font = readFileSync(new URL('../public/fonts/NotoSansKR-Regular-subset.ttf', import.meta.url));

beforeEach(async () => {
  await Promise.all([db.words.clear(), db.examples.clear(), db.sessions.clear(), db.settings.clear(), db.folders.clear()]);
});

/** 학습 기록·예문이 있는 단어장을 만든다. */
async function seed() {
  const a = await addWord('allocate', '할당하다, 배분하다', F);
  const b = await addWord('say "hi"', '인사하다\n(줄바꿈 포함)', F);
  const c = await addWord('revenue', '수익', { newFolderName: '두 번째 단어장' });
  await createFolder('빈 단어장');
  if (!a.ok || !b.ok || !c.ok) throw new Error('seed failed');
  const session = await createSession();
  const day = new Date('2026-12-04T09:00:00').getTime();
  await recordAnswer(a.word.id, true, session.id, day);
  await recordAnswer(a.word.id, false, session.id, day);
  await recordAnswer(a.word.id, true, session.id, day);
  await recordAnswer(c.word.id, true, session.id, day);
  await db.examples.bulkAdd([
    { id: 'e1', wordId: a.word.id, sentence: 'The budget was allocated to marketing.', translation: '예산이 마케팅에 배분되었다.', model: 'm', createdAt: 1 },
    { id: 'e2', wordId: a.word.id, sentence: 'We must allocate "enough" time, too.', translation: '충분한 시간도, 배정해야 한다.', model: 'm', createdAt: 2 }
  ]);
}

const snapshot = async () => {
  const words = await db.words.orderBy('wordKey').toArray();
  const examples = await db.examples.toArray();
  const folders = new Map((await db.folders.toArray()).map(folder => [folder.id, folder.name]));
  return words.map((word: Word) => ({
    word: word.word, meaning: word.meaning, folder: folders.get(word.folderId), source: word.source,
    studyCount: word.studyCount, wrongCount: word.wrongCount, correctCount: word.correctCount,
    level: word.level, nextReviewAt: word.nextReviewAt,
    examples: examples.filter(example => example.wordId === word.id).sort((x, y) => x.createdAt - y.createdAt).map(example => [example.sentence, example.translation])
  }));
};

const folderNames = async () => (await db.folders.orderBy('createdAt').toArray()).map(folder => folder.name);

describe('CSV 형식', () => {
  it('RFC 4180: 쉼표·따옴표·줄바꿈 칸을 감싸고, 줄 번호를 정확히 센다', () => {
    const csv = toCsv([['a', 'b,c'], ['say "hi"', 'x\r\ny'], ['z', '']]);
    expect(csv).toBe('a,"b,c"\r\n"say ""hi""","x\r\ny"\r\nz,\r\n');
    expect(parseCsv(csv)).toEqual([
      { cells: ['a', 'b,c'], line: 1 },
      { cells: ['say "hi"', 'x\r\ny'], line: 2 },
      { cells: ['z', ''], line: 4 }
    ]);
  });

  it('작업지시서 예시 행을 읽는다', () => {
    const text = 'schema_version,word,meaning,source,study_count,wrong_count,level,next_review_at,last_studied_at,created_at,examples_json\n' +
      '1,allocate,"할당하다, 배분하다",toeic,12,3,2,2026-12-08,2026-12-04,2026-11-20,"[{""sentence"":""The budget was allocated to marketing."",""translation"":""예산이 마케팅에 배분되었다.""}]"\n';
    const parsed = parseCsvBackup(text);
    expect(parsed.issues).toEqual([]);
    expect(parsed.records[0]).toMatchObject({
      word: 'allocate', meaning: '할당하다, 배분하다', source: 'toeic', study_count: 12, wrong_count: 3, level: 2,
      next_review_at: '2026-12-08', last_studied_at: '2026-12-04', created_at: '2026-11-20',
      examples: [{ sentence: 'The budget was allocated to marketing.', translation: '예산이 마케팅에 배분되었다.' }]
    });
  });

  it('UTF-8 BOM으로 시작하고 엑셀용 머리글을 쓴다', async () => {
    await seed();
    const csv = recordsToCsv((await collectBackup()).records);
    expect(csv.startsWith('﻿schema_version,word,meaning,')).toBe(true);
    expect(csv).toContain('"할당하다, 배분하다"');
  });

  it('파일 형식 버전은 DB 스키마 버전과 따로 센다 (DB가 올라도 형식이 같으면 그대로)', async () => {
    expect(SCHEMA_VERSION).toBeGreaterThan(BACKUP_VERSION);
    await seed();
    const csv = recordsToCsv((await collectBackup()).records);
    expect(csv.split('\r\n')[1].startsWith(`${BACKUP_VERSION},`)).toBe(true);
    expect(buildPayload([]).schema_version).toBe(BACKUP_VERSION);
    const header = 'schema_version,word,meaning,folder,source,study_count,wrong_count,level,next_review_at,last_studied_at,created_at,examples_json\n';
    expect(parseCsvBackup(`${header}${BACKUP_VERSION + 1},budget,예산,,user,0,0,0,,,,\n`).issues[0].reason).toContain('지원하지 않는 schema_version');
  });

  it('UTF-8이 아니면 EUC-KR로 다시 읽고, word·meaning 단순 목록을 받는다', () => {
    const eucKr = new Uint8Array([119, 111, 114, 100, 44, 109, 101, 97, 110, 105, 110, 103, 10, 97, 112, 112, 108, 101, 44, 187, 231, 176, 250, 44, 34, 184, 192, 192, 214, 180, 194, 44, 32, 176, 250, 192, 207, 34, 10]);
    const { text, encoding } = decodeText(eucKr);
    expect(encoding).toBe('euc-kr');
    const parsed = parseCsvBackup(text);
    expect(parsed.kind).toBe('simple');
    expect(parsed.records.map(record => [record.word, record.meaning])).toEqual([['apple', '사과']]);
  });

  it('머리글 없는 두 열 목록, 잘못된 행은 줄 번호와 함께 보고', () => {
    const parsed = parseCsvBackup('apple,사과\nbanana\n,빈 단어\nApple,중복\n');
    expect(parsed.records.map(record => record.word)).toEqual(['apple']);
    expect(parsed.issues.map(issue => issue.line)).toEqual([2, 3, 4]);
  });

  it('패러프레이징 CSV는 단어로 넣지 않는다', () => {
    const parsed = parseCsvBackup(`${UTF8_BOM}set,word,paraphrase,meaning\r\nDay 1,purchase,buy,사다\r\n`);
    expect(parsed.records).toEqual([]);
    expect(parsed.issues).toEqual([{ line: 1, reason: expect.stringContaining('패러프레이징 CSV예요') }]);
  });

  it('통계 칸이 잘못된 행은 건너뛰고 이유를 알려준다', () => {
    const parsed = parseCsvBackup('schema_version,word,meaning,source,study_count,wrong_count,level,next_review_at,last_studied_at,created_at,examples_json\n' +
      '1,a,가,user,3,5,0,,,,\n1,b,나,user,x,0,0,,,,\n1,c,다,user,1,0,9,,,,\n1,d,라,user,1,0,1,2026-13-01,,,\n1,e,마,user,1,0,1,,,,[oops\n1,f,바,user,1,0,1,2026-12-05,,,\n');
    expect(parsed.records.map(record => record.word)).toEqual(['f']);
    expect(parsed.issues.map(issue => issue.line)).toEqual([2, 3, 4, 5, 6]);
  });
});

describe('불러오기 적용', () => {
  it('내보낸 CSV를 빈 저장소에 불러오면 단어·횟수·복습일·예문이 모두 같다', async () => {
    await seed();
    const before = await snapshot();
    const csv = recordsToCsv((await collectBackup()).records);
    expect(csv.split(/\r?\n/)[0]).toContain('word,meaning,folder,');
    await Promise.all([db.words.clear(), db.examples.clear(), db.sessions.clear(), db.folders.clear()]);
    const parsed = parseCsvBackup(decodeText(new TextEncoder().encode(csv)).text);
    expect(parsed.issues).toEqual([]);
    expect(await previewImport(parsed)).toEqual({ newCount: 3, existingCount: 0, issueCount: 0, newFolders: ['테스트 단어장', '두 번째 단어장'] });
    expect(await applyImport(parsed, 'merge')).toMatchObject({ added: 3, foldersAdded: 2 });
    expect(await snapshot()).toEqual(before);
    // CSV에는 단어 행만 있어 빈 단어장은 복원되지 않는다 (PDF는 복원된다).
    expect(await folderNames()).toEqual(['테스트 단어장', '두 번째 단어장']);
  });

  it('합치기: 횟수는 큰 값, 복습일은 더 이른 날, 예문은 문장 기준 중복 제거', async () => {
    await seed();
    const records = (await collectBackup()).records;
    const allocate = records.find(record => record.word === 'allocate')!;
    const file = parsePayload(buildPayload([
      { ...allocate, study_count: 10, wrong_count: 1, level: 1, next_review_at: '2026-12-01', examples: [...allocate.examples, { sentence: 'A brand new sentence.', translation: '새 문장' }] },
      { ...allocate, word: 'budget', meaning: '예산', examples: [] }
    ]))!;
    expect(await previewImport(file)).toEqual({ newCount: 1, existingCount: 1, issueCount: 0, newFolders: [] });
    const result = await applyImport(file, 'merge');
    expect(result).toEqual({ added: 1, merged: 1, examplesAdded: 1, foldersAdded: 0 });
    const merged = (await db.words.where('wordKey').equals('allocate').first())!;
    expect(merged).toMatchObject({ studyCount: 10, wrongCount: 1, correctCount: 9, level: 1, nextReviewAt: '2026-12-01', meaning: '할당하다, 배분하다' });
    expect(await db.examples.where('wordId').equals(merged.id).count()).toBe(3);
  });

  it('덮어쓰기: 기존 단어·예문·테스트 기록을 지우고 파일 내용으로 교체', async () => {
    await seed();
    const file = parseCsvBackup('word,meaning\nzebra,얼룩말\n');
    await applyImport(file, 'overwrite');
    expect((await db.words.toArray()).map(word => word.word)).toEqual(['zebra']);
    expect(await db.examples.count()).toBe(0);
    expect(await db.sessions.count()).toBe(0);
  });

  it('중간에 실패하면 아무것도 바뀌지 않는다 (트랜잭션)', async () => {
    await seed();
    const before = await snapshot();
    const records = (await collectBackup()).records;
    const file = parsePayload(buildPayload([...records, { ...records[0], word: 'new-one', examples: [{ sentence: 'x', translation: 'y' }] }]))!;
    const spy = vi.spyOn(db.examples, 'bulkAdd').mockImplementationOnce(() => { throw new Error('disk full'); });
    await expect(applyImport(file, 'overwrite')).rejects.toThrow('disk full');
    spy.mockRestore();
    expect(await snapshot()).toEqual(before);
    expect(await db.sessions.count()).toBe(1);
  });
});

describe('PDF', () => {
  it('내보낸 PDF에서 /VocabData로 복원하면 데이터가 같다', async () => {
    await seed();
    const before = await snapshot();
    const backup = await collectBackup();
    const pdf = await buildPdf(buildPayload(backup.records, backup.folders), font, { includeExamples: true });
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
    const foldersBefore = await folderNames();
    await Promise.all([db.words.clear(), db.examples.clear(), db.folders.clear()]);
    const parsed = parsePayload(await readPdfPayload(pdf))!;
    expect(parsed.issues).toEqual([]);
    await applyImport(parsed, 'merge');
    expect(await snapshot()).toEqual(before);
    // PDF에는 단어장 목록도 들어 있어 빈 단어장까지 같은 순서로 복원된다.
    expect(await folderNames()).toEqual(foldersBefore);
    expect(foldersBefore).toContain('빈 단어장');
  });

  it('/VocabData가 없으면 첨부 vocab.json에서 읽는다', async () => {
    await seed();
    const payload = buildPayload((await collectBackup()).records);
    const doc = await PDFDocument.load(await buildPdf(payload, font, { includeExamples: false }));
    const info = doc.context.lookup(doc.context.trailerInfo.Info) as PDFDict;
    info.delete(PDFName.of('VocabData'));
    const stripped = await doc.save();
    expect(await readPdfPayload(stripped)).toEqual(payload);
  });

  it('다른 앱의 PDF는 null', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    expect(await readPdfPayload(await doc.save())).toBeNull();
    expect(parsePayload({ hello: 'world' })).toBeNull();
  });

  it('예문이 아주 많아도 여러 쪽으로 나뉘어 만들어진다', async () => {
    const examples = Array.from({ length: 120 }, (_, i) => ({ sentence: `Example sentence number ${i} with the word allocate in it.`, translation: `예문 ${i} 번역` }));
    const payload = buildPayload([{ word: 'allocate', meaning: '할당하다', folder: null, source: 'user', study_count: 0, wrong_count: 0, level: 0, next_review_at: null, last_studied_at: null, created_at: '2026-12-04', examples }]);
    const doc = await PDFDocument.load(await buildPdf(payload, font, { includeExamples: true }));
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });
});
