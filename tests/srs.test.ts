import { describe, expect, it } from 'vitest';
import { addDays, applyAnswer, daysBetween, isDateStr, isWeak, studyStreak, toDateStr } from '@/lib/srs';

const fresh = { studyCount: 0, wrongCount: 0, correctCount: 0, level: 0 };
const at = (date: string) => new Date(`${date}T10:00:00`).getTime();

describe('간격 반복', () => {
  it('정답이면 level +1, 간격 1→2→4→7→7일', () => {
    let word = { ...fresh };
    const expected = ['2026-12-05', '2026-12-06', '2026-12-08', '2026-12-11', '2026-12-11'];
    expected.forEach((next, index) => {
      const result = applyAnswer(word, true, at('2026-12-04'));
      expect(result.level).toBe(index + 1);
      expect(result.nextReviewAt).toBe(next);
      word = { ...word, ...result };
    });
    expect(word.studyCount).toBe(5);
    expect(word.correctCount).toBe(5);
  });

  it('오답이면 level 0, 내일 복습, 오답 횟수 +1', () => {
    const result = applyAnswer({ ...fresh, level: 4, studyCount: 4, correctCount: 4 }, false, at('2026-12-31'));
    expect(result).toMatchObject({ level: 0, nextReviewAt: '2027-01-01', studyCount: 5, wrongCount: 1, correctCount: 4 });
  });

  it('오답률 50% 이상이면 취약', () => {
    expect(isWeak({ studyCount: 4, wrongCount: 2 })).toBe(true);
    expect(isWeak({ studyCount: 4, wrongCount: 1 })).toBe(false);
    expect(isWeak({ studyCount: 0, wrongCount: 0 })).toBe(false);
  });
});

describe('날짜', () => {
  it('YYYY-MM-DD 계산', () => {
    expect(addDays('2026-02-27', 2)).toBe('2026-03-01');
    expect(daysBetween('2026-12-01', '2026-12-04')).toBe(3);
    expect(isDateStr('2026-02-30')).toBe(false);
    expect(isDateStr('2026-12-04')).toBe(true);
    expect(toDateStr(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('연속 학습일: 오늘 또는 어제까지 이어진 날 수', () => {
    expect(studyStreak(['2026-12-02', '2026-12-03', '2026-12-04'], '2026-12-04')).toBe(3);
    expect(studyStreak(['2026-12-02', '2026-12-03'], '2026-12-04')).toBe(2);
    expect(studyStreak(['2026-12-01', '2026-12-03'], '2026-12-04')).toBe(1);
    expect(studyStreak(['2026-12-01'], '2026-12-04')).toBe(0);
  });
});
