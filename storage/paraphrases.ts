import { uuid } from '@/lib/id';
import { checkDraft, cleanDraft, paraphraseKey, type DraftProblem, type ParaphraseDraft } from '@/lib/paraphrase';
import type { ParaphraseCsvIssue, ParaphraseCsvParseResult, ParaphraseCsvRecord } from '@/lib/paraphrase-csv';
import { applyAnswer } from '@/lib/srs';
import { db, folderNameKey, type Paraphrase, type ParaphraseSet } from './db';
import { MAX_FOLDER_NAME, cleanFolderName } from './folders';
import { addAnswerToSession } from './sessions';

/* ───────── 세트 ───────── */

/** 세트 이름 최대 글자 수 (단어장과 같다) */
export const MAX_SET_NAME = MAX_FOLDER_NAME;

export type SetNameProblem = 'empty' | 'too-long' | 'duplicate';

export const SET_NAME_MESSAGE: Record<SetNameProblem, string> = {
  empty: '세트 이름을 입력해 주세요.',
  'too-long': `세트 이름은 ${MAX_SET_NAME}자까지 쓸 수 있어요.`,
  duplicate: '같은 이름의 세트가 이미 있어요.'
};

/** 쌍을 넣을 곳: 기존 세트, 또는 이 이름으로 새로 만들 세트(같은 이름이 있으면 그 세트) */
export type SetTarget = { setId: string } | { newSetName: string };

export class SetError extends Error {
  constructor(public problem: SetNameProblem | 'missing') {
    super(problem === 'missing' ? '세트를 찾을 수 없어요. 다른 세트를 골라 주세요.' : SET_NAME_MESSAGE[problem]);
    this.name = 'SetError';
  }
}

/** 새 세트 이름 검사 (같은 이름은 문제가 아니다: 그 세트에 넣는다) */
export function checkSetName(name: string): 'empty' | 'too-long' | null {
  const clean = cleanFolderName(name);
  if (!clean) return 'empty';
  if (clean.length > MAX_SET_NAME) return 'too-long';
  return null;
}

export const listSets = () => db.paraphraseSets.orderBy('createdAt').toArray();

/** 아직 없는 '패러프레이징 N' 이름 (새 세트 기본값) */
export function nextSetName(sets: Pick<ParaphraseSet, 'nameKey'>[]): string {
  const taken = new Set(sets.map(set => set.nameKey));
  for (let number = 1; ; number += 1) {
    const name = `패러프레이징 ${number}`;
    if (!taken.has(folderNameKey(name))) return name;
  }
}

/** 쌍을 넣을 세트를 정한다. db.paraphraseSets를 포함한 트랜잭션 안에서 부른다. */
async function resolveSet(target: SetTarget, createdAt = Date.now()): Promise<{ set: ParaphraseSet; created: boolean }> {
  if ('setId' in target) {
    const set = await db.paraphraseSets.get(target.setId);
    if (!set) throw new SetError('missing');
    return { set, created: false };
  }
  const problem = checkSetName(target.newSetName);
  if (problem) throw new SetError(problem);
  const name = cleanFolderName(target.newSetName);
  const existing = await db.paraphraseSets.where('nameKey').equals(folderNameKey(name)).first();
  if (existing) return { set: existing, created: false };
  const set: ParaphraseSet = { id: uuid(), name, nameKey: folderNameKey(name), createdAt };
  await db.paraphraseSets.add(set);
  return { set, created: true };
}

export async function renameSet(id: string, name: string): Promise<'ok' | SetNameProblem | 'missing'> {
  const problem = checkSetName(name);
  if (problem) return problem;
  const clean = cleanFolderName(name);
  return db.transaction('rw', db.paraphraseSets, async () => {
    if (!(await db.paraphraseSets.get(id))) return 'missing' as const;
    const other = await db.paraphraseSets.where('nameKey').equals(folderNameKey(clean)).first();
    if (other && other.id !== id) return 'duplicate' as const;
    await db.paraphraseSets.update(id, { name: clean, nameKey: folderNameKey(clean) });
    return 'ok' as const;
  });
}

/** 세트와 그 안의 쌍을 함께 지운다. 지운 쌍 수를 돌려준다. */
export async function deleteSet(id: string): Promise<number> {
  return db.transaction('rw', db.paraphraseSets, db.paraphrases, async () => {
    const removed = await db.paraphrases.where('setId').equals(id).delete();
    await db.paraphraseSets.delete(id);
    return removed;
  });
}

/* ───────── 쌍 ───────── */

export function createParaphrase(draft: ParaphraseDraft, setId: string, createdAt = Date.now()): Paraphrase {
  const clean = cleanDraft(draft);
  return {
    id: uuid(),
    ...clean,
    pairKey: paraphraseKey(clean.word, clean.paraphrase),
    setId,
    createdAt,
    studyCount: 0,
    wrongCount: 0,
    correctCount: 0,
    lastStudiedAt: null,
    nextReviewAt: null,
    level: 0
  };
}

export interface AddParaphrasesResult {
  added: number;
  /** 이미 저장된 쌍이거나 목록 안에서 겹쳐 건너뛴 수 */
  skipped: number;
  /** 저장할 수 없는 항목(영어 표현이 아님 등) 수 */
  invalid: number;
  pairs: Paraphrase[];
  /** 쌍을 넣은 세트 (추가한 쌍이 없으면 null) */
  set: ParaphraseSet | null;
  setCreated: boolean;
}

/**
 * 쌍 여러 개를 한 세트에 넣는다. 같은 쌍(방향 무관)은 모든 세트를 통틀어 한 번만 저장한다.
 * 새 세트를 고른 경우, 실제로 저장할 쌍이 있을 때만 세트를 만든다. 순서는 입력 순서를 지킨다.
 */
export async function addParaphrases(drafts: ParaphraseDraft[], target: SetTarget): Promise<AddParaphrasesResult> {
  return db.transaction('rw', db.paraphrases, db.paraphraseSets, async () => {
    const existing = new Set((await db.paraphrases.orderBy('pairKey').keys()) as string[]);
    const now = Date.now();
    const records: Paraphrase[] = [];
    let skipped = 0;
    let invalid = 0;
    drafts.forEach((draft, index) => {
      if (checkDraft(draft)) { invalid += 1; return; }
      const record = createParaphrase(draft, '', now + index);
      if (existing.has(record.pairKey)) { skipped += 1; return; }
      existing.add(record.pairKey);
      records.push(record);
    });
    if (!records.length) return { added: 0, skipped, invalid, pairs: [], set: null, setCreated: false };
    const { set, created } = await resolveSet(target);
    for (const record of records) record.setId = set.id;
    await db.paraphrases.bulkAdd(records);
    return { added: records.length, skipped, invalid, pairs: records, set, setCreated: created };
  });
}

export async function updateParaphrase(id: string, draft: ParaphraseDraft): Promise<'ok' | 'missing' | 'duplicate' | DraftProblem> {
  const problem = checkDraft(draft);
  if (problem) return problem;
  const clean = cleanDraft(draft);
  const pairKey = paraphraseKey(clean.word, clean.paraphrase);
  return db.transaction('rw', db.paraphrases, async () => {
    if (!(await db.paraphrases.get(id))) return 'missing' as const;
    const other = await db.paraphrases.where('pairKey').equals(pairKey).first();
    if (other && other.id !== id) return 'duplicate' as const;
    await db.paraphrases.update(id, { ...clean, pairKey });
    return 'ok' as const;
  });
}

export const deleteParaphrase = (id: string) => db.paraphrases.delete(id);

/** 이미 저장된 쌍: 쌍 키 → 들어 있는 세트 이름 (미리보기에서 '이미 있음' 표시용) */
export async function findSavedPairs(keys: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(keys)];
  if (!unique.length) return new Map();
  const [pairs, sets] = await Promise.all([db.paraphrases.where('pairKey').anyOf(unique).toArray(), db.paraphraseSets.toArray()]);
  const names = new Map(sets.map(set => [set.id, set.name]));
  return new Map(pairs.map(pair => [pair.pairKey, names.get(pair.setId) ?? '']));
}

/* ───────── 퀴즈 ───────── */

/** 출제 범위: 세트 id, 또는 null이면 모든 세트 */
export type ParaphraseScope = string | null;

/** 범위 안의 쌍 (추가한 순서) */
export const getParaphrases = (scope: ParaphraseScope = null) =>
  scope === null ? db.paraphrases.orderBy('createdAt').toArray() : db.paraphrases.where('setId').equals(scope).sortBy('createdAt');

/** 오늘 복습할 쌍: 푼 적이 있고 nextReviewAt ≤ 오늘. 복습일이 이른 순 */
export async function getDueParaphrases(today: string, scope: ParaphraseScope = null): Promise<Paraphrase[]> {
  const due = await db.paraphrases
    .where('nextReviewAt').belowOrEqual(today)
    .filter(pair => pair.studyCount > 0 && (scope === null || pair.setId === scope))
    .toArray();
  return due.sort((a, b) => (a.nextReviewAt ?? '').localeCompare(b.nextReviewAt ?? ''));
}

/** 퀴즈 답 하나를 즉시 저장한다. 쌍의 통계·복습 일정과 회차 기록을 한 트랜잭션으로 갱신한다. */
export async function recordParaphraseAnswer(pairId: string, correct: boolean, sessionId: string, now = Date.now()): Promise<void> {
  await db.transaction('rw', db.paraphrases, db.sessions, async () => {
    const pair = await db.paraphrases.get(pairId);
    if (pair) await db.paraphrases.update(pairId, applyAnswer(pair, correct, now));
    await addAnswerToSession(sessionId, pairId, correct, now);
  });
}

/* ───────── CSV 가져오기·내보내기 ───────── */

/** CSV에서 한 세트로 들어갈 쌍들 */
export interface CsvImportGroup {
  /** 세트 이름. 같은 이름(대소문자·공백 무시)의 세트가 이미 있으면 그 세트의 이름 */
  name: string;
  /** 이미 있는 세트면 그 id, 새로 만들 세트면 null */
  setId: string | null;
  isNew: boolean;
  /** 새로 넣을 쌍 (파일 순서) */
  drafts: ParaphraseDraft[];
  /** 이미 저장된 쌍이거나 파일 안에서 겹쳐 건너뛸 수 */
  skipped: number;
}

export interface CsvImportPlan {
  /** 파일에 처음 나온 순서 */
  groups: CsvImportGroup[];
  added: number;
  skipped: number;
  /** 넣지 못하는 줄 (줄 번호 순) */
  issues: ParaphraseCsvIssue[];
}

/**
 * 읽은 CSV를 세트별로 나눠 무엇이 들어갈지 미리 계산한다(아직 저장하지 않는다).
 * 세트 칸이 빈 줄은 defaultSetName 세트로 간다. 같은 쌍(방향 무관)은 저장된 쌍·파일 안을 통틀어 한 번만 넣는다.
 */
export async function planCsvImport(parsed: ParaphraseCsvParseResult, defaultSetName: string): Promise<CsvImportPlan> {
  const [keys, sets] = await Promise.all([db.paraphrases.orderBy('pairKey').keys(), db.paraphraseSets.toArray()]);
  const existing = new Set(keys as string[]);
  const setByKey = new Map(sets.map(set => [set.nameKey, set]));
  const groups = new Map<string, CsvImportGroup>();
  const issues = [...parsed.issues];
  let added = 0;
  let skipped = 0;
  for (const record of parsed.records) {
    const name = cleanFolderName(record.set) || cleanFolderName(defaultSetName);
    const problem = checkSetName(name);
    if (problem) {
      issues.push({ line: record.line, message: SET_NAME_MESSAGE[problem] });
      continue;
    }
    const nameKey = folderNameKey(name);
    let group = groups.get(nameKey);
    if (!group) {
      const set = setByKey.get(nameKey);
      group = { name: set?.name ?? name, setId: set?.id ?? null, isNew: !set, drafts: [], skipped: 0 };
      groups.set(nameKey, group);
    }
    const key = paraphraseKey(record.word, record.paraphrase);
    if (existing.has(key)) {
      group.skipped += 1;
      skipped += 1;
      continue;
    }
    existing.add(key);
    group.drafts.push({ word: record.word, paraphrase: record.paraphrase, meaning: record.meaning });
    added += 1;
  }
  return { groups: [...groups.values()], added, skipped, issues: issues.sort((a, b) => a.line - b.line) };
}

export interface CsvImportResult {
  added: number;
  skipped: number;
  /** 쌍을 넣은 세트 (파일 순서) */
  sets: ParaphraseSet[];
  setsCreated: number;
}

/**
 * 계획대로 한 트랜잭션에 넣는다(중간에 실패하면 아무것도 들어가지 않는다). 계획한 뒤 다른 탭에서 같은 쌍이 들어왔으면 건너뛰고,
 * 넣을 쌍이 남지 않은 세트는 만들지 않는다. 새 세트·쌍은 파일 순서대로 now부터 1ms씩 늘린 시각을 받아 그 순서로 보인다.
 */
export async function applyCsvImport(plan: CsvImportPlan, now = Date.now()): Promise<CsvImportResult> {
  return db.transaction('rw', db.paraphrases, db.paraphraseSets, async () => {
    const existing = new Set((await db.paraphrases.orderBy('pairKey').keys()) as string[]);
    const records: Paraphrase[] = [];
    const sets: ParaphraseSet[] = [];
    let skipped = plan.skipped;
    let setsCreated = 0;
    for (const group of plan.groups) {
      const fresh: Paraphrase[] = [];
      for (const draft of group.drafts) {
        const record = createParaphrase(draft, '', now + records.length + fresh.length);
        if (existing.has(record.pairKey)) { skipped += 1; continue; }
        existing.add(record.pairKey);
        fresh.push(record);
      }
      if (!fresh.length) continue;
      const kept = group.setId ? await db.paraphraseSets.get(group.setId) : undefined;
      const { set, created } = kept ? { set: kept, created: false } : await resolveSet({ newSetName: group.name }, now + sets.length);
      for (const record of fresh) record.setId = set.id;
      records.push(...fresh);
      sets.push(set);
      if (created) setsCreated += 1;
    }
    await db.paraphrases.bulkAdd(records);
    return { added: records.length, skipped, sets, setsCreated };
  });
}

/** CSV로 내보낼 쌍: 세트 순서 → 추가한 순서. scope가 세트 id면 그 세트만 */
export async function paraphraseCsvRows(scope: ParaphraseScope = null): Promise<ParaphraseCsvRecord[]> {
  const [sets, pairs] = await Promise.all([listSets(), getParaphrases(scope)]);
  const order = new Map(sets.map((set, index) => [set.id, index]));
  const rank = (pair: Paraphrase) => order.get(pair.setId) ?? sets.length;
  const names = new Map(sets.map(set => [set.id, set.name]));
  return [...pairs]
    .sort((a, b) => rank(a) - rank(b) || a.createdAt - b.createdAt)
    .map(pair => ({ set: names.get(pair.setId) ?? '', word: pair.word, paraphrase: pair.paraphrase, meaning: pair.meaning }));
}
