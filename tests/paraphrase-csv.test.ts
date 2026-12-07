import { describe, expect, it } from 'vitest';
import { UTF8_BOM } from '@/lib/csv';
import { MISSING_COLUMNS_MESSAGE, paraphraseCsvFileName, paraphrasesToCsv, parseParaphraseCsv } from '@/lib/paraphrase-csv';

const strip = (records: { line: number }[]) => records.map(({ line, ...record }) => record);

describe('패러프레이징 CSV 쓰기', () => {
  it('BOM·CRLF·머리글 set,word,paraphrase,meaning, 쉼표·큰따옴표가 든 칸은 감싼다', () => {
    const csv = paraphrasesToCsv([
      { set: 'Day 1', word: 'purchase', paraphrase: 'buy', meaning: '사다, 구입하다' },
      { set: 'Day "2"', word: 'assist', paraphrase: 'help', meaning: '' }
    ]);
    expect(csv).toBe(`${UTF8_BOM}set,word,paraphrase,meaning\r\nDay 1,purchase,buy,"사다, 구입하다"\r\n"Day ""2""",assist,help,\r\n`);
  });

  it('쓴 파일을 다시 읽으면 같은 내용이다', () => {
    const records = [
      { set: 'A', word: 'purchase', paraphrase: 'buy', meaning: '사다, 구입하다' },
      { set: '세트, 둘', word: 'get in touch with', paraphrase: 'contact', meaning: '연락하다\n(전화·메일)' },
      { set: '', word: 'reserve', paraphrase: 'book', meaning: '' }
    ];
    const parsed = parseParaphraseCsv(paraphrasesToCsv(records));
    expect(parsed.issues).toEqual([]);
    expect(strip(parsed.records)).toEqual(records.map(record => ({ ...record, meaning: record.meaning.replace(/\s+/g, ' ') })));
    expect(parsed.records.map(record => record.line)).toEqual([2, 3, 5]);
  });

  it('파일 이름: 전체는 paraphrases-날짜.csv, 세트 하나면 파일 이름에 못 쓰는 글자를 바꾼 세트 이름이 들어간다', () => {
    const now = new Date('2026-12-07T09:00:00');
    expect(paraphraseCsvFileName(null, now)).toBe('paraphrases-2026-12-07.csv');
    expect(paraphraseCsvFileName({ name: 'Part 5/6: 어휘?' }, now)).toBe('paraphrases-Part 5_6_ 어휘_-2026-12-07.csv');
  });
});

describe('패러프레이징 CSV 읽기', () => {
  it('머리글은 순서가 달라도, 한국어 이름·괄호 설명이 붙어도 열을 찾는다', () => {
    const parsed = parseParaphraseCsv('뜻,바꿔 쓴 표현,원래 표현(word),세트 이름\n돕다,help,assist,Day 1\n');
    expect(strip(parsed.records)).toEqual([{ set: 'Day 1', word: 'assist', paraphrase: 'help', meaning: '돕다' }]);
  });

  it('set·meaning 열은 없어도 되고, 모르는 열은 무시한다', () => {
    const parsed = parseParaphraseCsv('No,Word,Paraphrase,Memo\n1,purchase,buy,메모\n');
    expect(strip(parsed.records)).toEqual([{ set: '', word: 'purchase', paraphrase: 'buy', meaning: '' }]);
  });

  it('뜻이 마지막 열이면 큰따옴표 없이 쉼표로 늘어난 칸도 뜻으로 붙인다', () => {
    const parsed = parseParaphraseCsv('set,word,paraphrase,meaning\nA,purchase,buy,사다, 구입하다\n');
    expect(parsed.records[0].meaning).toBe('사다, 구입하다');
  });

  it('머리글이 없으면 원래 표현, 바꿔 쓴 표현, 뜻 순서로 읽는다', () => {
    const parsed = parseParaphraseCsv('purchase,buy,사다, 구입하다\r\nreserve,book\r\n');
    expect(strip(parsed.records)).toEqual([
      { set: '', word: 'purchase', paraphrase: 'buy', meaning: '사다, 구입하다' },
      { set: '', word: 'reserve', paraphrase: 'book', meaning: '' }
    ]);
    expect(parsed.records.map(record => record.line)).toEqual([1, 2]);
  });

  it('첫 줄에 열 이름이 하나뿐이면 머리글이 아니라 데이터로 읽는다', () => {
    const parsed = parseParaphraseCsv('set,arrange,정하다\nbook,reserve,예약하다\n');
    expect(parsed.records.map(record => [record.word, record.paraphrase])).toEqual([['set', 'arrange'], ['book', 'reserve']]);
  });

  it('형식이 틀린 줄은 줄 번호와 이유를 알려 주고, 빈 줄은 조용히 건너뛴다', () => {
    const parsed = parseParaphraseCsv([
      'set,word,paraphrase,meaning',
      'A,purchase,,사다',
      'A,구입하다,buy,',
      ',,,',
      'A,buy,Buy,',
      `A,${'a'.repeat(61)},buy,`,
      'A,purchase,buy,사다'
    ].join('\n'));
    expect(parsed.issues).toEqual([
      { line: 2, message: '두 표현을 모두 적어 주세요.' },
      { line: 3, message: '표현은 영어로 적어 주세요(한글은 뜻 칸에).' },
      { line: 5, message: '두 표현이 같아요.' },
      { line: 6, message: '표현은 60자까지 쓸 수 있어요.' }
    ]);
    expect(parsed.records.map(record => record.line)).toEqual([7]);
  });

  it('표현의 공백·뜻 앞 기호를 정리한다', () => {
    const parsed = parseParaphraseCsv('word,paraphrase,meaning\n  get  in touch   with ,contact,: 연락하다\n');
    expect(strip(parsed.records)).toEqual([{ set: '', word: 'get in touch with', paraphrase: 'contact', meaning: '연락하다' }]);
  });

  it('단어 백업 CSV처럼 원래 표현·바꿔 쓴 표현 열이 없는 머리글이면 아무것도 넣지 않는다', () => {
    const full = parseParaphraseCsv('schema_version,word,meaning,folder,source,study_count\n2,invoice,청구서,Day 1,user,0\n');
    expect(full).toEqual({ records: [], issues: [{ line: 1, message: MISSING_COLUMNS_MESSAGE }] });
    expect(parseParaphraseCsv('word,meaning\ninvoice,청구서\n').records).toEqual([]);
  });

  it('빈 파일', () => {
    expect(parseParaphraseCsv('')).toEqual({ records: [], issues: [{ line: 1, message: '빈 파일이에요.' }] });
    expect(parseParaphraseCsv(UTF8_BOM).issues).toHaveLength(1);
  });
});
