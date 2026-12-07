import type { Word } from '@/storage/db';

/**
 * 간격 반복 일정.
 * level 0~5, 인덱스 = level. 정답이면 level +1 후 그 level의 간격만큼 뒤로 미룬다.
 * 간격: 1일 → 2일 → 4일 → 7일(최대). 오답이면 level 0, 내일 다시 복습.
 */
export const MAX_LEVEL = 5;
export const REVIEW_INTERVALS = [1, 1, 2, 4, 7, 7] as const;

const pad = (value: number) => String(value).padStart(2, '0');

/** 로컬 시간 기준 YYYY-MM-DD */
export function toDateStr(input: Date | number = new Date()): string {
  const date = typeof input === 'number' ? new Date(input) : input;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const todayStr = () => toDateStr(new Date());

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDateStr(value: string): boolean {
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return toDateStr(date) === value;
}

/** YYYY-MM-DD → 그 날 로컬 자정의 Date */
export function parseDateStr(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(dateStr: string, days: number): string {
  const date = parseDateStr(dateStr);
  date.setDate(date.getDate() + days);
  return toDateStr(date);
}

/** b - a 일수 (달력 날짜 기준) */
export function daysBetween(a: string, b: string): number {
  const diff = parseDateStr(b).getTime() - parseDateStr(a).getTime();
  return Math.round(diff / 86_400_000);
}

/** 답 하나를 반영한 뒤의 단어 통계 */
export function applyAnswer(word: Pick<Word, 'studyCount' | 'wrongCount' | 'correctCount' | 'level'>, correct: boolean, now = Date.now()) {
  const today = toDateStr(now);
  const level = correct ? Math.min(word.level + 1, MAX_LEVEL) : 0;
  return {
    studyCount: word.studyCount + 1,
    wrongCount: word.wrongCount + (correct ? 0 : 1),
    correctCount: word.correctCount + (correct ? 1 : 0),
    lastStudiedAt: now,
    level,
    nextReviewAt: addDays(today, REVIEW_INTERVALS[level])
  };
}

/** 학습 이력이 있고 복습 예정일이 오늘이거나 지난 단어 (패러프레이징 쌍에도 쓴다) */
export const isDue = (word: Pick<Word, 'studyCount' | 'nextReviewAt'>, today: string) =>
  word.studyCount > 0 && word.nextReviewAt !== null && word.nextReviewAt <= today;

export const wrongRate = (word: Pick<Word, 'studyCount' | 'wrongCount'>) =>
  word.studyCount > 0 ? word.wrongCount / word.studyCount : 0;

/** 정답률 = (studyCount − wrongCount) / studyCount. 학습 전이면 null */
export const accuracy = (word: Pick<Word, 'studyCount' | 'wrongCount'>) =>
  word.studyCount > 0 ? (word.studyCount - word.wrongCount) / word.studyCount : null;

/** 오답률 50% 이상이면 취약 단어 */
export const isWeak = (word: Pick<Word, 'studyCount' | 'wrongCount'>) => word.studyCount > 0 && wrongRate(word) >= 0.5;

/** 오늘(또는 어제)까지 하루도 빠지지 않고 학습한 날 수 */
export function studyStreak(studyDays: Iterable<string>, today: string): number {
  const days = new Set(studyDays);
  let cursor = days.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (days.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}
