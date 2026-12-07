import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';

export type Direction = 'en2ko' | 'ko2en' | 'mixed';

/** 암기 모드에서 카드 앞면에 보여 줄 쪽: 영어만 보고 뜻 떠올리기 / 뜻만 보고 영어 떠올리기 */
export type StudySide = 'word' | 'meaning';

/** 패러프레이징 퀴즈 방향: 원래 표현 → 바꿔 쓴 표현 고르기 / 바꿔 쓴 표현 → 원래 표현 고르기 / 섞기 */
export type ParaphraseDirection = 'forward' | 'backward' | 'mixed';

/** 이 기기에만 저장되는 설정. API 키도 여기(IndexedDB)에만 저장된다. */
export interface Settings {
  geminiApiKey: string;
  geminiModel: string;
  /** 한 회차 문제 수 (5~100) */
  questionsPerTest: number;
  /** 오답 보기 수 (3~5). 보기는 정답 1개 + 이 수만큼 */
  choices: number;
  direction: Direction;
  notifyEnabled: boolean;
  /** 기본 토익 단어 사용 여부 — 로그인·DB 기능과 함께 제공 예정(현재 UI만 존재) */
  useToeicWords: boolean;
  /** 토익 단어 시딩 버전 — 제공 예정, 0이면 시딩 안 함 */
  seedVersion: number;
  lastVisitAt: number | null;
  /** 접속 시 복습 모달을 마지막으로 띄운 날 (YYYY-MM-DD) */
  lastReminderDate: string | null;
  lastExportAt: number | null;
  /** 첫 실행 때 영구 저장(navigator.storage.persist)을 요청했는지 */
  persistRequested: boolean;
  /** 테스트 출제 범위로 고른 단어장 id. null이면 모든 단어장 */
  testScope: string | null;
  studySide: StudySide;
  /** 단어를 마지막으로 추가한 단어장 (단어 추가 칸의 기본 선택) */
  lastFolderId: string | null;
  /** 패러프레이징 퀴즈 방향. 문제 수·보기 수는 단어 테스트 설정을 같이 쓴다 */
  paraphraseDirection: ParaphraseDirection;
}

/** Google AI 공식 문서 기준 신규 프로젝트 권장 Flash 계열 모델 (2026-12 확인) */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const DEFAULT_SETTINGS: Settings = {
  geminiApiKey: '',
  geminiModel: DEFAULT_GEMINI_MODEL,
  questionsPerTest: 20,
  choices: 3,
  direction: 'en2ko',
  notifyEnabled: false,
  useToeicWords: false,
  seedVersion: 0,
  lastVisitAt: null,
  lastReminderDate: null,
  lastExportAt: null,
  persistRequested: false,
  testScope: null,
  studySide: 'word',
  lastFolderId: null,
  paraphraseDirection: 'forward'
};

const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

export function normalizeSettings(raw: Partial<Record<keyof Settings, unknown>>): Settings {
  const merged = { ...DEFAULT_SETTINGS, ...raw } as Settings;
  return {
    ...merged,
    geminiApiKey: typeof merged.geminiApiKey === 'string' ? merged.geminiApiKey : '',
    geminiModel: typeof merged.geminiModel === 'string' && merged.geminiModel.trim() ? merged.geminiModel.trim() : DEFAULT_GEMINI_MODEL,
    questionsPerTest: clampInt(merged.questionsPerTest, 5, 100, DEFAULT_SETTINGS.questionsPerTest),
    choices: clampInt(merged.choices, 3, 5, DEFAULT_SETTINGS.choices),
    direction: ['en2ko', 'ko2en', 'mixed'].includes(merged.direction) ? merged.direction : 'en2ko',
    notifyEnabled: merged.notifyEnabled === true,
    useToeicWords: merged.useToeicWords === true,
    persistRequested: merged.persistRequested === true,
    testScope: typeof merged.testScope === 'string' && merged.testScope ? merged.testScope : null,
    studySide: merged.studySide === 'meaning' ? 'meaning' : 'word',
    lastFolderId: typeof merged.lastFolderId === 'string' && merged.lastFolderId ? merged.lastFolderId : null,
    paraphraseDirection: ['forward', 'backward', 'mixed'].includes(merged.paraphraseDirection) ? merged.paraphraseDirection : 'forward'
  };
}

export async function getSettings(): Promise<Settings> {
  const rows = await db.settings.toArray();
  return normalizeSettings(Object.fromEntries(rows.map(row => [row.key, row.value])));
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  await db.settings.put({ key, value });
}

export async function deleteSetting(key: keyof Settings): Promise<void> {
  await db.settings.delete(key);
}

/** 설정을 실시간으로 구독한다. 로딩 중에는 undefined */
export function useSettings(): Settings | undefined {
  return useLiveQuery(getSettings, []);
}
