import { uuid } from '@/lib/id';
import { toDateStr } from '@/lib/srs';
import { db, type Session } from './db';

/** 테스트 회차를 시작할 때 빈 기록을 만든다. 답할 때마다 recordAnswer가 채운다. */
export async function createSession(now = Date.now()): Promise<Session> {
  const session: Session = { id: uuid(), startedAt: now, endedAt: null, total: 0, correct: 0, wrongWordIds: [] };
  await db.sessions.add(session);
  return session;
}

/** 한 문제 이상 푼 날짜 목록 (연속 학습일 계산용) */
export function studyDays(sessions: Session[]): string[] {
  return sessions.filter(session => session.total > 0).map(session => toDateStr(session.endedAt ?? session.startedAt));
}
