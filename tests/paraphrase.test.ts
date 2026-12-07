import { describe, expect, it } from 'vitest';
import { buildParaphraseQuestion, buildParaphraseQuestions, checkDraft, cleanMeaning, meaningSenses, paraphraseKey, parseParaphraseLine, parseParaphraseText, synonymGroups } from '@/lib/paraphrase';
import { pickWords } from '@/lib/quiz';
import type { Paraphrase } from '@/storage/db';
import { createParaphrase } from '@/storage/paraphrases';

const make = (list: [string, string, string][], setId = 'set-1') =>
  list.map(([word, paraphrase, meaning], index) => createParaphrase({ word, paraphrase, meaning }, setId, index));

const pool = make([
  ['purchase', 'buy', '사다, 구입하다'],
  ['reserve', 'book', '예약하다, 잡아 두다'],
  ['assist', 'help', '돕다, 거들다'],
  ['relocate', 'move', '이전하다, 옮기다'],
  ['submit', 'hand in', '제출하다'],
  ['hand in', 'turn in', '내다, 제출하다'],
  ['vacant', 'empty', '비어 있는, 빈'],
  ['unoccupied', 'available', '비어 있는, 이용 가능한'],
  ['renovate', 'remodel', '개조하다, 보수하다'],
  ['refurbish', 'spruce up', '새로 꾸미다, 보수하다'],
  ['launch', 'introduce', '출시하다, 내놓다'],
  ['merge', 'combine', '합치다, 합병하다'],
  // 뜻이 겹치지 않게 적은 이어진 쌍: 묶음 규칙만으로 걸러져야 한다
  ['ship', 'dispatch', '발송하다'],
  ['dispatch', 'mail out', '우편으로 부치다']
]);
const find = (word: string) => pool.find(pair => pair.word === word)!;
const texts = (pair: Paraphrase, direction: 'forward' | 'backward', distractorCount = 5) =>
  buildParaphraseQuestion(pair, { candidates: pool, direction, distractorCount }).options.map(option => option.text);

describe('텍스트 한 줄 읽기', () => {
  it.each([
    ['purchase → buy : 사다, 구입하다', 'purchase', 'buy', '사다, 구입하다'],
    ['contact → get in touch with : 연락하다, 연락을 취하다', 'contact', 'get in touch with', '연락하다, 연락을 취하다'],
    ['assist -> help (돕다)', 'assist', 'help', '돕다'],
    ['reserve => book 예약하다', 'reserve', 'book', '예약하다'],
    ['go over = review', 'go over', 'review', ''],
    ['3. relocate ⇒ move: 이전하다', 'relocate', 'move', '이전하다'],
    ['- follow-up → review - 후속 조치', 'follow-up', 'review', '후속 조치'],
    ['merge - combine - 합치다', 'merge', 'combine', '합치다'],
    ['renovate\tremodel\t개조하다, 보수하다', 'renovate', 'remodel', '개조하다, 보수하다']
  ])('%s', (line, word, paraphrase, meaning) => {
    expect(parseParaphraseLine(line)).toEqual({ word, paraphrase, meaning });
  });

  it('바꿔 쓴 표현이 없거나, 한글이거나, 두 표현이 같거나, 한 줄에 두 쌍이 붙으면 실패', () => {
    expect(parseParaphraseLine('invoice - 청구서')).toBeNull();
    expect(parseParaphraseLine('purchase → 사다')).toBeNull();
    expect(parseParaphraseLine('purchase → Purchase')).toBeNull();
    expect(parseParaphraseLine('purchase → buy assist → help')).toBeNull();
    expect(parseParaphraseLine('well-known')).toBeNull();
    expect(parseParaphraseLine('   ')).toBeNull();
  });
});

describe('여러 줄 읽기', () => {
  it('뜻이 다음 줄에 있으면 앞 쌍에 붙이고, 붙일 곳 없는 줄은 알려 준다', () => {
    const result = parseParaphraseText([
      'purchase → buy',
      ': 사다, 구입하다',
      '',
      'assist → help',
      '돕다, 거들다',
      'merge → combine : 합치다',
      ': 합병하다',
      'purchase → buy assist → help',
      '---'
    ].join('\r\n'));
    expect(result.items).toEqual([
      { word: 'purchase', paraphrase: 'buy', meaning: '사다, 구입하다', line: 1 },
      { word: 'assist', paraphrase: 'help', meaning: '돕다, 거들다', line: 4 },
      { word: 'merge', paraphrase: 'combine', meaning: '합치다', line: 6 }
    ]);
    expect(result.invalidLines).toEqual([7, 8, 9]);
  });
});

describe('쌍 정리·검사', () => {
  it('중복 키는 대소문자·공백·방향을 무시한다', () => {
    expect(paraphraseKey(' Purchase ', 'buy')).toBe(paraphraseKey('BUY', 'purchase'));
    expect(paraphraseKey('hand  in', 'submit')).toBe(paraphraseKey('submit', 'hand in'));
    expect(paraphraseKey('submit', 'hand in')).not.toBe(paraphraseKey('submit', 'turn in'));
  });

  it('저장할 수 있는 쌍인지 검사', () => {
    expect(checkDraft({ word: 'purchase', paraphrase: 'buy', meaning: '' })).toBeNull();
    expect(checkDraft({ word: 'get in touch with', paraphrase: 'contact', meaning: '연락하다' })).toBeNull();
    expect(checkDraft({ word: 'purchase', paraphrase: ' ', meaning: '사다' })).toBe('empty');
    expect(checkDraft({ word: '구입하다', paraphrase: 'buy', meaning: '' })).toBe('not-english');
    expect(checkDraft({ word: 'Buy', paraphrase: ' buy ', meaning: '' })).toBe('same');
    expect(checkDraft({ word: 'a'.repeat(61), paraphrase: 'buy', meaning: '' })).toBe('too-long');
    expect(checkDraft({ word: 'purchase', paraphrase: 'buy', meaning: '뜻'.repeat(201) })).toBe('meaning-too-long');
  });

  it('뜻 앞의 기호와 감싼 괄호를 뗀다', () => {
    expect(cleanMeaning(' :  사다,  구입하다')).toBe('사다, 구입하다');
    expect(cleanMeaning('(돕다)')).toBe('돕다');
    expect(cleanMeaning('(v) 사다 (격식)')).toBe('(v) 사다 (격식)');
  });
});

describe('같은 뜻 묶음', () => {
  it('A → B, B → C 로 이어진 표현을 한 묶음으로 본다', () => {
    const groups = synonymGroups([
      { word: 'submit', paraphrase: 'hand in' },
      { word: 'hand in', paraphrase: 'turn in' },
      { word: 'Ship', paraphrase: 'dispatch' },
      { word: 'mail', paraphrase: 'dispatch' },
      { word: 'purchase', paraphrase: 'buy' }
    ]);
    expect(groups.get('submit')).toBe(groups.get('turn in'));
    expect(groups.get('ship')).toBe(groups.get('mail'));
    expect(groups.get('submit')).not.toBe(groups.get('ship'));
    expect(groups.get('purchase')).not.toBe(groups.get('submit'));
  });

  it('뜻은 쉼표로 나누고 띄어쓰기는 무시한다', () => {
    expect(meaningSenses('비어 있는, 이용 가능한')).toEqual(new Set(['비어있는', '이용가능한']));
    expect(meaningSenses('')).toEqual(new Set());
  });
});

describe('객관식 문제', () => {
  it('원래 → 바꿔 쓴: 문제는 원래 표현, 정답은 바꿔 쓴 표현, 보기는 겹치지 않는다', () => {
    for (let round = 0; round < 30; round++) {
      const question = buildParaphraseQuestion(find('purchase'), { candidates: pool, direction: 'forward', distractorCount: 4 });
      expect(question.prompt).toBe('purchase');
      expect(question.options).toHaveLength(5);
      expect(question.options[question.answerIndex]).toEqual({ text: 'buy', partner: 'purchase', meaning: '사다, 구입하다' });
      expect(new Set(question.options.map(option => option.text.toLowerCase())).size).toBe(5);
      expect(question.options.map(option => option.text)).not.toContain('purchase');
    }
  });

  it('바꿔 쓴 → 원래: 문제는 바꿔 쓴 표현, 보기는 원래 표현', () => {
    const question = buildParaphraseQuestion(find('reserve'), { candidates: pool, direction: 'backward', distractorCount: 3 });
    expect(question.prompt).toBe('book');
    expect(question.options[question.answerIndex]).toEqual({ text: 'reserve', partner: 'book', meaning: '예약하다, 잡아 두다' });
    expect(question.options.every(option => pool.some(pair => pair.word === option.text))).toBe(true);
  });

  it('이어진 표현(submit → hand in, hand in → turn in)은 오답 보기로 나오지 않는다', () => {
    for (let round = 0; round < 50; round++) {
      expect(texts(find('ship'), 'forward', 13)).not.toContain('mail out');
      expect(texts(find('dispatch'), 'backward', 13)).not.toContain('ship');
      expect(texts(find('submit'), 'forward')).not.toContain('turn in');
      const backward = buildParaphraseQuestion(find('hand in'), { candidates: pool, direction: 'backward', distractorCount: 5 });
      expect(backward.prompt).toBe('turn in');
      expect(backward.options[backward.answerIndex].text).toBe('hand in');
      expect(backward.options.map(option => option.text)).not.toContain('submit');
    }
  });

  it('뜻이 겹치는 쌍(vacant → empty / unoccupied → available: 비어 있는)은 오답 보기로 나오지 않는다', () => {
    for (let round = 0; round < 50; round++) {
      expect(texts(find('vacant'), 'forward')).not.toContain('available');
      expect(texts(find('unoccupied'), 'backward')).not.toContain('vacant');
      expect(texts(find('renovate'), 'forward')).not.toContain('spruce up');
    }
  });

  it('세트 안에서 먼저 고르고, 모자라면 다른 세트에서 채운다. 그래도 모자라면 있는 만큼만', () => {
    const small = make([['alpha', 'first', '첫째'], ['bravo', 'second', '둘째']], 'small');
    const filled = buildParaphraseQuestion(small[0], { candidates: small, fallback: [...small, ...pool], direction: 'forward', distractorCount: 3 });
    expect(filled.options).toHaveLength(4);
    expect(filled.options.map(option => option.text)).toContain('second');
    const own = buildParaphraseQuestion(find('purchase'), { candidates: pool, fallback: [...pool, ...small], direction: 'forward', distractorCount: 3 });
    expect(own.options.some(option => option.text === 'first' || option.text === 'second')).toBe(false);
    expect(buildParaphraseQuestion(small[0], { candidates: small, direction: 'forward', distractorCount: 3 }).options).toHaveLength(2);
  });

  it('섞기는 두 방향이 모두 나온다', () => {
    const directions = new Set(buildParaphraseQuestions(pool, { candidates: pool, direction: 'mixed', distractorCount: 3 }).map(question => question.direction));
    expect(directions).toEqual(new Set(['forward', 'backward']));
  });

  it('출제 순서: 복습 예정 → 오답률 높은 → 적게 푼 쌍', () => {
    const [due, weak, ...rest] = make([['due', 'x1', ''], ['weak', 'x2', ''], ['a', 'x3', ''], ['b', 'x4', ''], ['c', 'x5', '']]);
    const studied = rest.map(pair => ({ ...pair, studyCount: 5, nextReviewAt: '2026-12-20' }));
    const fresh = make([['fresh', 'x6', '']])[0];
    for (let round = 0; round < 20; round++) {
      const picked = pickWords([...studied, fresh, { ...weak, studyCount: 4, wrongCount: 3, nextReviewAt: '2026-12-20' }, { ...due, studyCount: 2, nextReviewAt: '2026-12-01' }], 3, '2026-12-07');
      expect(new Set(picked.map(pair => pair.word))).toEqual(new Set(['due', 'weak', 'fresh']));
    }
  });
});
