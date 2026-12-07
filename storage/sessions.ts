import { uuid } from '@/lib/id';
import { toDateStr } from '@/lib/srs';
import { db, type Session, type SessionKind } from './db';

/** 테스트·퀴즈 회차를 시작할 때 빈 기록을 만든다. 답할 때마다 addAnswerToSession이 채운다. */
export async function createSession(kind: SessionKind = 'word', now = Date.now()): Promise<Session> {
  const session: Session = { id: uuid(), kind, startedAt: now, endedAt: null, total: 0, correct: 0, wrongWordIds: [] };
  await db.sessions.add(session);
  return session;
}

/** 답 하나를 회차 기록에 더한다. db.sessions를 포함한 트랜잭션 안에서 부른다. itemId: 단어 id 또는 쌍 id */
export async function addAnswerToSession(sessionId: string, itemId: string, correct: boolean, now: number): Promise<void> {
  const session = await db.sessions.get(sessionId);
  if (!session) return;
  await db.sessions.update(sessionId, {
    total: session.total + 1,
    correct: session.correct + (correct ? 1 : 0),
    wrongWordIds: correct || session.wrongWordIds.includes(itemId) ? session.wrongWordIds : [...session.wrongWordIds, itemId],
    endedAt: now
  });
}

/** 한 문제 이상 푼 날짜 목록 (연속 학습일 계산용). 단어 테스트와 패러프레이징 퀴즈를 모두 센다. */
export function studyDays(sessions: Session[]): string[] {
  return sessions.filter(session => session.total > 0).map(session => toDateStr(session.endedAt ?? session.startedAt));
}
