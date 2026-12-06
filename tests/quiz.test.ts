import { describe, expect, it } from 'vitest';
import { buildQuestion, buildQuestions, pickWords, shuffle } from '@/lib/quiz';
import { createWord } from '@/storage/words';
import type { Word } from '@/storage/db';

const make = (count: number) => Array.from({ length: count }, (_, i) => createWord(`word${i}`, `뜻${i}`, 'folder-1'));

describe('셔플과 출제', () => {
  it('Fisher–Yates: 원소는 그대로, 원본은 바뀌지 않음', () => {
    const items = [1, 2, 3, 4, 5];
    const result = shuffle(items);
    expect([...result].sort()).toEqual(items);
    expect(items).toEqual([1, 2, 3, 4, 5]);
  });

  it('단어 20개로 10회 반복: 매번 순서가 다르고 한 회차에 중복이 없다', () => {
    const words = make(20);
    const orders = new Set<string>();
    for (let round = 0; round < 10; round++) {
      const picked = pickWords(words, 20, '2026-12-04');
      expect(new Set(picked.map(word => word.id)).size).toBe(20);
      orders.add(picked.map(word => word.word).join(','));
    }
    expect(orders.size).toBe(10);
  });

  it('우선순위: 복습 예정 → 오답률 높은 → 학습 적은 단어', () => {
    const words = make(10);
    const due: Word = { ...words[0], studyCount: 3, wrongCount: 0, nextReviewAt: '2026-12-01' };
    const weak: Word = { ...words[1], studyCount: 4, wrongCount: 3, nextReviewAt: '2026-12-10' };
    const studied: Word[] = words.slice(2).map(word => ({ ...word, studyCount: 5, nextReviewAt: '2026-12-10' }));
    const fresh = createWord('fresh', '새 단어', 'folder-1');
    for (let i = 0; i < 20; i++) {
      const picked = pickWords([...studied, fresh, weak, due], 3, '2026-12-04');
      expect(new Set(picked.map(word => word.word))).toEqual(new Set(['word0', 'word1', 'fresh']));
    }
  });
});

describe('보기 생성', () => {
  it('정답 1개 + 오답 보기 N개, 정답과 같은 뜻의 단어는 보기에서 제외', () => {
    const target = createWord('big', '큰', 'folder-1');
    const same = createWord('large', '큰', 'folder-1');
    const others = make(10);
    for (let i = 0; i < 30; i++) {
      const question = buildQuestion(target, [target, same, ...others], 'en2ko', 4);
      expect(question.options).toHaveLength(5);
      expect(question.options[question.answerIndex]).toBe('큰');
      expect(question.options.filter(option => option === '큰')).toHaveLength(1);
      expect(new Set(question.options).size).toBe(5);
    }
  });

  it('뜻→영어: 보기는 영어 단어, 같은 뜻 단어 제외', () => {
    const target = createWord('big', '큰', 'folder-1');
    const same = createWord('large', '큰', 'folder-1');
    const question = buildQuestion(target, [target, same, ...make(5)], 'ko2en', 3);
    expect(question.prompt).toBe('큰');
    expect(question.options[question.answerIndex]).toBe('big');
    expect(question.options).not.toContain('large');
  });

  it('섞기 방향은 두 방향이 모두 나온다', () => {
    const words = make(30);
    const directions = new Set(buildQuestions(words, words, 'mixed', 3).map(question => question.direction));
    expect(directions).toEqual(new Set(['en2ko', 'ko2en']));
  });
});
