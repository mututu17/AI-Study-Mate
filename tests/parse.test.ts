import { describe, expect, it } from 'vitest';
import { chunkLines, parseBulk, parseLine, planBulk } from '@/lib/parse';

describe('일괄 입력 한 줄 파싱', () => {
  it.each([
    ['allocate\t할당하다, 배분하다', 'allocate', '할당하다, 배분하다'],
    ['allocate - 할당하다', 'allocate', '할당하다'],
    ['allocate: 할당하다, 배분하다', 'allocate', '할당하다, 배분하다'],
    ['allocate, 할당하다, 배분하다', 'allocate', '할당하다, 배분하다'],
    ['e-mail - 이메일', 'e-mail', '이메일'],
    ['well-known-잘 알려진', 'well-known', '잘 알려진'],
    ['allocate: 할당-하다', 'allocate', '할당-하다'],
    ['carry out\t수행하다 - 실행하다', 'carry out', '수행하다 - 실행하다']
  ])('%s', (line, word, meaning) => {
    expect(parseLine(line)).toEqual({ word, meaning });
  });

  it('구분자가 없거나 한쪽이 비면 실패', () => {
    expect(parseLine('allocate')).toBeNull();
    expect(parseLine('allocate -')).toBeNull();
    expect(parseLine('well-known')).toBeNull();
  });

  it('여러 줄: 빈 줄은 무시하고 잘못된 줄 번호를 알려준다', () => {
    const result = parseBulk('allocate\t할당하다\n\nbudget\nrevenue: 수익\r\n');
    expect(result.pairs.map(pair => [pair.word, pair.line])).toEqual([['allocate', 1], ['revenue', 4]]);
    expect(result.invalidLines).toEqual([3]);
  });
});

describe('AI 정리용 분류', () => {
  it('영어 단어 + 한글 뜻인 줄만 바로 저장하고, 나머지는 AI에 맡긴다', () => {
    const plan = planBulk([
      'allocate - 할당하다',
      'revenue budget invoice',
      'negotiate 협상하다',
      'merger, acquisition, audit',
      '할당하다: allocate',
      '',
      'e-mail - 이메일'
    ].join('\n'));
    expect(plan.pairs.map(pair => [pair.word, pair.line])).toEqual([['allocate', 1], ['e-mail', 7]]);
    expect(plan.unclear).toEqual([
      { line: 2, text: 'revenue budget invoice' },
      { line: 3, text: 'negotiate 협상하다' },
      { line: 4, text: 'merger, acquisition, audit' },
      { line: 5, text: '할당하다: allocate' }
    ]);
  });

  it('글자 수 한도로 줄을 묶고, 너무 긴 줄은 공백에서 나눈다', () => {
    const lines = [{ line: 1, text: 'aaa bbb' }, { line: 2, text: 'ccc' }, { line: 3, text: 'dddd eeee ffff gggg' }];
    const chunks = chunkLines(lines, 12);
    expect(chunks).toEqual([
      { text: 'aaa bbb\nccc', lines: [1, 2] },
      { text: 'dddd eeee', lines: [3] },
      { text: 'ffff gggg', lines: [3] }
    ]);
    expect(chunks.every(chunk => chunk.text.length <= 12)).toBe(true);
    expect(chunkLines([], 100)).toEqual([]);
  });
});
