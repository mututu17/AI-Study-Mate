import { db, DEFAULT_FOLDER_NAME, folderNameKey, type Example, type Folder, type Word, type WordSource } from '@/storage/db';
import { MAX_FOLDER_NAME, cleanFolderName } from '@/storage/folders';
import { normalizeWord } from '@/storage/words';
import { uuid } from './id';
import { normalizeSentence } from './gemini';
import { UTF8_BOM, parseCsv, toCsv } from './csv';
import { MAX_LEVEL, isDateStr, parseDateStr, toDateStr } from './srs';

/**
 * 내보내기·불러오기 공통 형식.
 * CSV 한 행 = 단어 하나, PDF에는 같은 내용을 JSON으로 숨겨 넣는다.
 * 테스트 회차 기록(sessions)은 담지 않는다(단어별 통계만 복원 대상).
 * schema_version 2부터 단어마다 단어장(folder) 이름이 들어간다. 1 버전 파일의 단어는 '기본 단어장'으로 들어간다.
 */

export const APP_ID = 'ai-study-mate-vocab';

/**
 * 내보내기 파일 형식 버전(파일의 schema_version). IndexedDB 스키마 버전과 따로 센다:
 * DB에 저장소가 늘어도(예: 스키마 3의 패러프레이징) 파일 형식이 그대로면 올리지 않아야 이전 버전 앱도 파일을 읽는다.
 */
export const BACKUP_VERSION = 2;

export const CSV_COLUMNS = ['schema_version', 'word', 'meaning', 'folder', 'source', 'study_count', 'wrong_count', 'level', 'next_review_at', 'last_studied_at', 'created_at', 'examples_json'] as const;

export interface BackupExample {
  sentence: string;
  translation: string;
}

export interface BackupRecord {
  word: string;
  meaning: string;
  /** 단어장 이름. 없으면(예전 파일·단순 목록) 불러올 때 '기본 단어장' */
  folder: string | null;
  source: WordSource;
  study_count: number;
  wrong_count: number;
  level: number;
  next_review_at: string | null;
  last_studied_at: string | null;
  created_at: string | null;
  examples: BackupExample[];
}

export interface BackupFolder {
  name: string;
  created_at: string | null;
}

export interface BackupPayload {
  app: typeof APP_ID;
  schema_version: number;
  exported_at: string;
  /** 단어장 목록 (빈 단어장도 복원하기 위해 따로 담는다) */
  folders?: BackupFolder[];
  words: BackupRecord[];
}

/* ───────── 내보내기 ───────── */

/** 단어장 순서(만든 순) → 단어 추가 순으로 정렬해 단어장별로 모아 둔다. */
export function toRecords(words: Word[], examples: Example[], folders: Folder[] = []): BackupRecord[] {
  const byWord = new Map<string, Example[]>();
  for (const example of [...examples].sort((a, b) => a.createdAt - b.createdAt)) {
    byWord.set(example.wordId, [...(byWord.get(example.wordId) ?? []), example]);
  }
  const folderOrder = new Map([...folders].sort((a, b) => a.createdAt - b.createdAt).map((folder, index) => [folder.id, index]));
  const folderName = new Map(folders.map(folder => [folder.id, folder.name]));
  const order = (word: Word) => folderOrder.get(word.folderId) ?? Number.MAX_SAFE_INTEGER;
  return [...words].sort((a, b) => order(a) - order(b) || a.createdAt - b.createdAt).map(word => ({
    word: word.word,
    meaning: word.meaning,
    folder: folderName.get(word.folderId) ?? null,
    source: word.source,
    study_count: word.studyCount,
    wrong_count: word.wrongCount,
    level: word.level,
    next_review_at: word.nextReviewAt,
    last_studied_at: word.lastStudiedAt === null ? null : toDateStr(word.lastStudiedAt),
    created_at: toDateStr(word.createdAt),
    examples: (byWord.get(word.id) ?? []).map(({ sentence, translation }) => ({ sentence, translation }))
  }));
}

export const toBackupFolders = (folders: Folder[]): BackupFolder[] =>
  [...folders].sort((a, b) => a.createdAt - b.createdAt).map(folder => ({ name: folder.name, created_at: toDateStr(folder.createdAt) }));

/** 내보낼 단어 기록과 단어장 목록 */
export async function collectBackup(): Promise<{ records: BackupRecord[]; folders: BackupFolder[] }> {
  const [words, examples, folders] = await Promise.all([db.words.toArray(), db.examples.toArray(), db.folders.toArray()]);
  return { records: toRecords(words, examples, folders), folders: toBackupFolders(folders) };
}

/** UTF-8 BOM 포함(엑셀 한글 깨짐 방지) RFC 4180 CSV */
export function recordsToCsv(records: BackupRecord[]): string {
  const rows = records.map(record => [
    BACKUP_VERSION, record.word, record.meaning, record.folder ?? '', record.source, record.study_count, record.wrong_count, record.level,
    record.next_review_at ?? '', record.last_studied_at ?? '', record.created_at ?? '',
    record.examples.length ? JSON.stringify(record.examples) : ''
  ]);
  return UTF8_BOM + toCsv([[...CSV_COLUMNS], ...rows]);
}

export function buildPayload(records: BackupRecord[], folders: BackupFolder[] = [], now = new Date()): BackupPayload {
  return { app: APP_ID, schema_version: BACKUP_VERSION, exported_at: now.toISOString(), folders, words: records };
}

export const exportFileName = (extension: 'csv' | 'pdf', now = new Date()) => `vocab-${toDateStr(now)}.${extension}`;

/* ───────── 불러오기: 파싱·검증 ───────── */

export interface ParsedRecord extends BackupRecord {
  /** CSV는 줄 번호, PDF 데이터는 항목 번호 */
  line: number;
}

export interface ParseIssue {
  line: number;
  reason: string;
}

export interface ParsedFile {
  /** full: 이 앱의 내보내기 형식, simple: word·meaning 두 열짜리 단순 목록 */
  kind: 'full' | 'simple';
  records: ParsedRecord[];
  issues: ParseIssue[];
  /** 오류 위치 표기: CSV는 '줄', PDF는 '항목' */
  unit: '줄' | '항목';
  /** 파일에 따로 적힌 단어장 목록 (PDF 데이터). 빈 단어장도 복원한다 */
  folders: BackupFolder[];
}

const SIMPLE_WORD_HEADERS = ['word', '단어', '영어', '영단어', 'english'];
const SIMPLE_MEANING_HEADERS = ['meaning', '뜻', '의미', '한국어', 'korean'];

function readCount(value: unknown, label: string): number {
  if (value === undefined || value === null || value === '') return 0;
  const number = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(number) || number < 0) throw new Error(`${label}이(가) 0 이상의 정수가 아니에요`);
  return number;
}

function readDate(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (isDateStr(text)) return text;
  if (/^\d{4}-\d{2}-\d{2}T/.test(text) && !Number.isNaN(Date.parse(text))) return toDateStr(new Date(text));
  throw new Error(`${label} 날짜 형식이 올바르지 않아요 (YYYY-MM-DD)`);
}

function readExamples(value: unknown): BackupExample[] {
  if (value === undefined || value === null || value === '') return [];
  let list = value;
  if (typeof value === 'string') {
    try { list = JSON.parse(value); } catch { throw new Error('examples_json이 올바른 JSON이 아니에요'); }
  }
  if (!Array.isArray(list)) throw new Error('예문 목록이 배열이 아니에요');
  return list.map(item => {
    const sentence = typeof item?.sentence === 'string' ? item.sentence.trim() : '';
    const translation = typeof item?.translation === 'string' ? item.translation.trim() : '';
    if (!sentence) throw new Error('예문 문장이 비어 있어요');
    return { sentence, translation };
  });
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : typeof value === 'number' ? String(value) : '';
}

function readFolder(value: unknown): string | null {
  const name = cleanFolderName(readText(value));
  if (!name) return null;
  if (name.length > MAX_FOLDER_NAME) throw new Error(`단어장 이름은 ${MAX_FOLDER_NAME}자까지 쓸 수 있어요`);
  return name;
}

/** 행 하나를 검증해 BackupRecord로 만든다. 잘못되면 이유를 담은 Error를 던진다. */
export function validateRecord(raw: Record<string, unknown>, kind: 'full' | 'simple'): BackupRecord {
  const word = readText(raw.word);
  const meaning = readText(raw.meaning);
  if (!word) throw new Error('단어가 비어 있어요');
  if (!meaning) throw new Error('뜻이 비어 있어요');
  if (kind === 'simple') {
    return { word, meaning, folder: null, source: 'user', study_count: 0, wrong_count: 0, level: 0, next_review_at: null, last_studied_at: null, created_at: null, examples: [] };
  }
  const version = raw.schema_version === undefined || raw.schema_version === '' ? BACKUP_VERSION : readCount(raw.schema_version, 'schema_version');
  if (version < 1 || version > BACKUP_VERSION) throw new Error(`지원하지 않는 schema_version(${version})이에요. 앱을 최신으로 열어 주세요`);
  const sourceText = readText(raw.source) || 'user';
  if (sourceText !== 'user' && sourceText !== 'toeic') throw new Error(`source는 user 또는 toeic이어야 해요`);
  const study = readCount(raw.study_count, '학습 횟수');
  const wrong = readCount(raw.wrong_count, '오답 횟수');
  if (wrong > study) throw new Error('오답 횟수가 학습 횟수보다 많아요');
  const level = readCount(raw.level, 'level');
  if (level > MAX_LEVEL) throw new Error(`level은 0~${MAX_LEVEL}이어야 해요`);
  return {
    word,
    meaning,
    folder: readFolder(raw.folder),
    source: sourceText,
    study_count: study,
    wrong_count: wrong,
    level,
    next_review_at: readDate(raw.next_review_at, '다음 복습일'),
    last_studied_at: readDate(raw.last_studied_at, '마지막 학습일'),
    created_at: readDate(raw.created_at, '추가일'),
    examples: readExamples(raw.examples ?? raw.examples_json)
  };
  // schema_version이 올라가면 여기서 이전 버전 행을 새 형식으로 옮긴다.
}

function collect(rows: { raw: Record<string, unknown>; line: number }[], kind: ParsedFile['kind'], unit: ParsedFile['unit']): ParsedFile {
  const result: ParsedFile = { kind, records: [], issues: [], unit, folders: [] };
  const seen = new Map<string, number>();
  for (const { raw, line } of rows) {
    try {
      const record = validateRecord(raw, kind);
      const key = normalizeWord(record.word);
      const first = seen.get(key);
      if (first !== undefined) throw new Error(`같은 단어가 ${unit} ${first}에도 있어요`);
      seen.set(key, line);
      result.records.push({ ...record, line });
    } catch (error) {
      result.issues.push({ line, reason: error instanceof Error ? error.message : '알 수 없는 오류' });
    }
  }
  return result;
}

export function parseCsvBackup(text: string): ParsedFile {
  const rows = parseCsv(text);
  if (!rows.length) return { kind: 'simple', records: [], issues: [{ line: 1, reason: '빈 파일이에요' }], unit: '줄', folders: [] };
  const header = rows[0].cells.map(cell => cell.trim().toLowerCase());
  // 패러프레이징 CSV(set,word,paraphrase,meaning)를 단어로 잘못 넣지 않도록 막는다.
  if (header.includes('paraphrase')) {
    return { kind: 'simple', records: [], issues: [{ line: rows[0].line, reason: "패러프레이징 CSV예요. '패러프레이징' 화면의 'CSV 파일로 가져오기'로 넣어 주세요" }], unit: '줄', folders: [] };
  }
  const wordIndex = header.indexOf('word');
  const meaningIndex = header.indexOf('meaning');

  if (wordIndex !== -1 && meaningIndex !== -1) {
    const kind = header.includes('schema_version') || header.includes('study_count') ? 'full' : 'simple';
    return collect(rows.slice(1).map(row => ({
      line: row.line,
      raw: Object.fromEntries(header.map((name, index) => [name, row.cells[index] ?? '']))
    })), kind, '줄');
  }

  // word, meaning 두 열짜리 단순 목록 (머리글은 있어도 없어도 된다)
  const hasHeader = SIMPLE_WORD_HEADERS.includes(header[0]) && SIMPLE_MEANING_HEADERS.includes(header[1] ?? '');
  return collect((hasHeader ? rows.slice(1) : rows).map(row => ({
    line: row.line,
    raw: { word: row.cells[0], meaning: row.cells[1] }
  })), 'simple', '줄');
}

/** PDF에 숨겨 둔 JSON. 이 앱의 데이터가 아니면 null */
export function parsePayload(json: unknown): ParsedFile | null {
  const payload = json as Partial<BackupPayload> | null;
  if (!payload || payload.app !== APP_ID || !Array.isArray(payload.words)) return null;
  const parsed = collect(payload.words.map((raw, index) => ({
    line: index + 1,
    raw: { schema_version: payload.schema_version, ...(raw as object) } as Record<string, unknown>
  })), 'full', '항목');
  const seen = new Set<string>();
  for (const item of Array.isArray(payload.folders) ? payload.folders : []) {
    try {
      const name = readFolder((item as BackupFolder | null)?.name);
      if (!name || seen.has(folderNameKey(name))) continue;
      seen.add(folderNameKey(name));
      parsed.folders.push({ name, created_at: readDate((item as BackupFolder).created_at, '단어장 만든 날') });
    } catch { /* 잘못된 단어장 항목은 건너뛴다. 단어 쪽 이름으로 다시 만들어진다 */ }
  }
  return parsed;
}

/** 파일을 적용하면 새로 생길 단어장 이름들 */
function incomingFolderNames(parsed: ParsedFile): string[] {
  const names = new Map<string, string>();
  for (const folder of parsed.folders) names.set(folderNameKey(folder.name), folder.name);
  for (const record of parsed.records) {
    const name = record.folder ?? DEFAULT_FOLDER_NAME;
    if (!names.has(folderNameKey(name))) names.set(folderNameKey(name), name);
  }
  return [...names.values()];
}

/* ───────── 불러오기: 미리보기·적용 ───────── */

export interface ImportPreview {
  newCount: number;
  existingCount: number;
  issueCount: number;
  /** 합치기로 적용할 때 새로 만들어질 단어장 이름 (덮어쓰기는 파일의 단어장으로 모두 바뀐다) */
  newFolders: string[];
}

export async function previewImport(parsed: ParsedFile): Promise<ImportPreview> {
  const existing = new Set((await db.words.orderBy('wordKey').keys()) as string[]);
  const existingFolders = new Set((await db.folders.orderBy('nameKey').keys()) as string[]);
  const newRecords = parsed.records.filter(record => !existing.has(normalizeWord(record.word)));
  // 합치기에서 이미 있는 단어는 원래 단어장에 그대로 두므로, 새 단어가 들어갈 단어장만 센다.
  const needed = incomingFolderNames({ ...parsed, records: newRecords });
  return {
    newCount: newRecords.length,
    existingCount: parsed.records.length - newRecords.length,
    issueCount: parsed.issues.length,
    newFolders: needed.filter(name => !existingFolders.has(folderNameKey(name)))
  };
}

const dateToTime = (date: string | null) => (date === null ? null : parseDateStr(date).getTime());

function recordToWord(record: BackupRecord, order: number, now: number, folderId: string): Word {
  return {
    id: uuid(),
    word: record.word,
    wordKey: normalizeWord(record.word),
    meaning: record.meaning,
    source: record.source,
    // 날짜만 저장되므로 같은 날 추가한 단어는 파일 순서를 유지하도록 order(ms)를 더한다.
    createdAt: (dateToTime(record.created_at) ?? now) + order,
    studyCount: record.study_count,
    wrongCount: record.wrong_count,
    correctCount: record.study_count - record.wrong_count,
    lastStudiedAt: dateToTime(record.last_studied_at),
    nextReviewAt: record.next_review_at,
    level: record.level,
    folderId
  };
}

const earlier = (a: string | null, b: string | null) => (a === null ? b : b === null ? a : a <= b ? a : b);
const later = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));

/** 합치기 규칙: 횟수·level은 큰 값, 복습일은 더 이른 날, 뜻·출처·단어장은 기존 값 유지 */
export function mergeWord(current: Word, record: BackupRecord, order: number, now: number): Word {
  const studyCount = Math.max(current.studyCount, record.study_count);
  const wrongCount = Math.max(current.wrongCount, record.wrong_count);
  const incoming = recordToWord(record, order, now, current.folderId);
  return {
    ...current,
    studyCount,
    wrongCount,
    correctCount: studyCount - wrongCount,
    level: Math.max(current.level, record.level),
    nextReviewAt: earlier(current.nextReviewAt, record.next_review_at),
    lastStudiedAt: later(current.lastStudiedAt, incoming.lastStudiedAt),
    createdAt: record.created_at === null ? current.createdAt : Math.min(current.createdAt, incoming.createdAt)
  };
}

export type ImportMode = 'merge' | 'overwrite';

/**
 * 불러오기를 한 트랜잭션으로 적용한다. 중간에 실패하면 아무것도 바뀌지 않는다.
 * merge: 같은 단어는 mergeWord 규칙으로 합치고(단어장은 그대로), 예문은 문장 기준 중복 제거 후 추가.
 *        새 단어는 파일에 적힌 단어장에 넣고, 그런 단어장이 없으면 만든다.
 * overwrite: 단어장·단어·예문·테스트 기록을 모두 지우고 파일 내용으로 교체 (설정은 유지)
 */
export async function applyImport(parsed: ParsedFile, mode: ImportMode): Promise<{ added: number; merged: number; examplesAdded: number; foldersAdded: number }> {
  return db.transaction('rw', [db.words, db.examples, db.sessions, db.folders], async () => {
    if (mode === 'overwrite') {
      await Promise.all([db.words.clear(), db.examples.clear(), db.sessions.clear(), db.folders.clear()]);
    }
    const existing = new Map((await db.words.toArray()).map(word => [word.wordKey, word]));
    const folders = new Map((await db.folders.toArray()).map(folder => [folder.nameKey, folder]));
    const now = Date.now();
    let added = 0;
    let merged = 0;
    let examplesAdded = 0;
    let foldersAdded = 0;

    const folderFor = async (name: string, createdAt: string | null = null): Promise<Folder> => {
      const key = folderNameKey(name);
      const found = folders.get(key);
      if (found) return found;
      const folder: Folder = { id: uuid(), name, nameKey: key, createdAt: (dateToTime(createdAt) ?? now) + foldersAdded };
      await db.folders.add(folder);
      folders.set(key, folder);
      foldersAdded += 1;
      return folder;
    };
    // 빈 단어장까지 파일 순서대로 먼저 만든다.
    for (const folder of parsed.folders) await folderFor(folder.name, folder.created_at);

    for (const [order, record] of parsed.records.entries()) {
      const current = existing.get(normalizeWord(record.word));
      let wordId: string;
      let knownSentences: Set<string>;
      if (current) {
        const next = mergeWord(current, record, order, now);
        await db.words.put(next);
        existing.set(next.wordKey, next);
        wordId = current.id;
        knownSentences = new Set((await db.examples.where('wordId').equals(wordId).toArray()).map(example => normalizeSentence(example.sentence)));
        merged += 1;
      } else {
        const word = recordToWord(record, order, now, (await folderFor(record.folder ?? DEFAULT_FOLDER_NAME)).id);
        await db.words.add(word);
        existing.set(word.wordKey, word);
        wordId = word.id;
        knownSentences = new Set();
        added += 1;
      }
      const newExamples: Example[] = [];
      for (const example of record.examples) {
        const key = normalizeSentence(example.sentence);
        if (knownSentences.has(key)) continue;
        knownSentences.add(key);
        newExamples.push({ id: uuid(), wordId, sentence: example.sentence, translation: example.translation, model: 'import', createdAt: now + examplesAdded + newExamples.length });
      }
      if (newExamples.length) await db.examples.bulkAdd(newExamples);
      examplesAdded += newExamples.length;
    }
    return { added, merged, examplesAdded, foldersAdded };
  });
}
