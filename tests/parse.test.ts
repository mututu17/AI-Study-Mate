import { describe, expect, it } from 'vitest';
import { parseBulk, parseLine } from '@/lib/parse';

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
