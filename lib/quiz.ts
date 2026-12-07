import type { Word, WordSource } from '@/storage/db';
import type { Direction } from '@/storage/settings';
import { isDue, wrongRate } from './srs';

/** 출제 순서를 정하는 데 쓰는 학습 기록 (단어와 패러프레이징 쌍 공통) */
export type Schedulable = Pick<Word, 'studyCount' | 'wrongCount' | 'nextReviewAt'> & { source?: WordSource };

export const MIN_WORDS_FOR_TEST = 4;

export type QuestionDirection = 'en2ko' | 'ko2en';

export interface Question {
  wordId: string;
  word: string;
  meaning: string;
  direction: QuestionDirection;
  /** 문제로 보여줄 글: 영어→뜻이면 단어, 뜻→영어면 뜻 */
  prompt: string;
  options: string[];
  answerIndex: number;
}

export type Rng = () => number;

/** Fisher–Yates 셔플 (원본은 바꾸지 않는다) */
export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export const normalizeMeaning = (meaning: string) => meaning.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * 한 회차에 낼 단어를 고른다. 같은 단어는 한 번만 나온다.
 * 우선순위: 복습 예정일이 지난 단어(사용자 추가 단어 먼저) → 오답률 높은 단어 → 학습 횟수 적은 단어 → 나머지 무작위.
 * 우선순위로 뽑은 뒤 순서는 다시 셔플한다.
 */
export function pickWords<T extends Schedulable>(pool: readonly T[], count: number, today: string, rng: Rng = Math.random): T[] {
  // 출처가 없는 항목(패러프레이징 쌍)은 사용자 추가 단어와 같은 순위로 본다.
  const tier = (word: T) => (isDue(word, today) ? (word.source === 'toeic' ? 1 : 0) : 2);
  // 먼저 섞어 두면 안정 정렬이라 같은 순위끼리는 무작위 순서가 된다.
  const ranked = shuffle(pool, rng).sort((a, b) =>
    tier(a) - tier(b) || wrongRate(b) - wrongRate(a) || a.studyCount - b.studyCount);
  return shuffle(ranked.slice(0, count), rng);
}

/**
 * 문제 하나를 만든다. 오답 보기는 다른 단어의 뜻(뜻→영어면 단어)에서 뽑고,
 * 정답과 뜻이 같은 단어와 서로 겹치는 보기는 뺀다. 후보가 모자라면 있는 만큼만 쓴다.
 */
export function buildQuestion(target: Word, candidates: readonly Word[], direction: QuestionDirection, distractorCount: number, rng: Rng = Math.random): Question {
  const answerMeaning = normalizeMeaning(target.meaning);
  const optionKey = (word: Word) => (direction === 'en2ko' ? normalizeMeaning(word.meaning) : word.wordKey);
  const optionText = (word: Word) => (direction === 'en2ko' ? word.meaning : word.word);
  const seen = new Set([optionKey(target)]);
  const distractors: string[] = [];
  for (const word of shuffle(candidates, rng)) {
    if (distractors.length >= distractorCount) break;
    if (word.id === target.id || normalizeMeaning(word.meaning) === answerMeaning) continue;
    const key = optionKey(word);
    if (seen.has(key)) continue;
    seen.add(key);
    distractors.push(optionText(word));
  }
  const correct = optionText(target);
  const options = shuffle([correct, ...distractors], rng);
  return {
    wordId: target.id,
    word: target.word,
    meaning: target.meaning,
    direction,
    prompt: direction === 'en2ko' ? target.word : target.meaning,
    options,
    answerIndex: options.indexOf(correct)
  };
}

export function buildQuestions(targets: readonly Word[], candidates: readonly Word[], direction: Direction, distractorCount: number, rng: Rng = Math.random): Question[] {
  return targets.map(word => buildQuestion(
    word,
    candidates,
    direction === 'mixed' ? (rng() < 0.5 ? 'en2ko' : 'ko2en') : direction,
    distractorCount,
    rng
  ));
}
