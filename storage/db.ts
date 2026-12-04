import Dexie, { type Table, type Transaction } from 'dexie';

/**
 * 브라우저 IndexedDB 저장소 (Dexie.js).
 * 서버·DB 없이 모든 데이터는 이 브라우저에만 저장된다.
 */

export type WordSource = 'toeic' | 'user';

export interface Word {
  id: string;
  word: string;
  /** 중복 판정용 키: word를 소문자·앞뒤 공백 제거한 값 */
  wordKey: string;
  meaning: string;
  source: WordSource;
  createdAt: number;
  /** 테스트에서 문제로 나온 횟수 */
  studyCount: number;
  /** 그중 틀린 횟수 */
  wrongCount: number;
  correctCount: number;
  lastStudiedAt: number | null;
  /** 다음 복습일 (로컬 날짜 YYYY-MM-DD). 한 번도 풀지 않았으면 null */
  nextReviewAt: string | null;
  /** 간격 반복 단계 0~5 */
  level: number;
}

export interface Example {
  id: string;
  wordId: string;
  sentence: string;
  translation: string;
  model: string;
  createdAt: number;
}

export interface Session {
  id: string;
  startedAt: number;
  endedAt: number | null;
  total: number;
  correct: number;
  wrongWordIds: string[];
}

export interface SettingRow {
  key: string;
  value: unknown;
}

interface SchemaStep {
  version: number;
  stores: Record<string, string>;
  /** 이전 버전 데이터를 새 구조로 옮기는 마이그레이션. 기존 데이터를 지우지 않는다. */
  upgrade?: (tx: Transaction) => Promise<void>;
}

/**
 * 스키마 변경 이력. 구조를 바꿀 때는 기존 항목을 고치지 말고 새 버전을 뒤에 추가한다.
 * 예)
 * {
 *   version: 2,
 *   stores: { words: 'id, &wordKey, source, createdAt, nextReviewAt, level' },
 *   upgrade: tx => tx.table('words').toCollection().modify(word => { word.level ??= 0; })
 * }
 */
const SCHEMA_STEPS: SchemaStep[] = [
  {
    version: 1,
    stores: {
      words: 'id, &wordKey, source, createdAt, nextReviewAt',
      examples: 'id, wordId, createdAt',
      sessions: 'id, startedAt',
      settings: 'key'
    }
  }
];

/** 현재 데이터 스키마 버전. 내보내기 파일의 schema_version에도 쓰인다. */
export const SCHEMA_VERSION = SCHEMA_STEPS[SCHEMA_STEPS.length - 1].version;

export class VocabDB extends Dexie {
  words!: Table<Word, string>;
  examples!: Table<Example, string>;
  sessions!: Table<Session, string>;
  settings!: Table<SettingRow, string>;

  constructor(name = 'ai-study-mate-vocab') {
    super(name);
    for (const step of SCHEMA_STEPS) {
      const version = this.version(step.version).stores(step.stores);
      if (step.upgrade) version.upgrade(step.upgrade);
    }
  }
}

export const db = new VocabDB();

/**
 * 브라우저가 저장 공간 부족 시 데이터를 임의로 지우지 않도록 영구 저장을 요청한다.
 * 지원하지 않는 브라우저에서는 조용히 false를 돌려준다.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
