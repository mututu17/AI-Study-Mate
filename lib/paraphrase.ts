import type { Paraphrase } from '@/storage/db';
import type { ParaphraseDirection } from '@/storage/settings';
import { shuffle, type Rng } from './quiz';

/**
 * 패러프레이징(같은 뜻으로 바꿔 쓰는 표현) 쌍 다루기: 정리·중복 판정·텍스트 파싱·객관식 문제 만들기.
 * 쌍은 "원래 표현 → 바꿔 쓴 표현 : 한국어 뜻" 모양이다. 예: purchase → buy : 사다, 구입하다
 */

export interface ParaphraseDraft {
  word: string;
  paraphrase: string;
  meaning: string;
}

/** 표현 하나의 최대 글자 수 ('get in touch with' 같은 숙어도 넉넉히 들어간다) */
export const MAX_EXPRESSION = 60;
export const MAX_MEANING = 200;
/** 퀴즈를 시작할 수 있는 최소 쌍 수 (정답 1개 + 오답 보기 3개) */
export const MIN_PAIRS_FOR_QUIZ = 4;

const HANGUL = /[ㄱ-ㆎ가-힣]/;
const LATIN = /[A-Za-z]/;

export const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/** 같은 표현 판정: 소문자·공백 정리 */
export const expressionKey = (text: string) => squash(text).toLowerCase();

/** 쌍의 중복 판정 키. 방향과 무관하다(purchase → buy 와 buy → purchase 는 같은 쌍). 정리한 표현에는 탭이 없어 구분자로 쓴다. */
export const paraphraseKey = (word: string, paraphrase: string) =>
  [expressionKey(word), expressionKey(paraphrase)].sort().join('\t');

/** 뜻 앞의 ':' 같은 기호와 뜻 전체를 감싼 괄호를 뗀다. */
export function cleanMeaning(meaning: string): string {
  let text = squash(meaning).replace(/^[:：=~\-–—]+\s*/, '');
  if (/^\(.*\)$/.test(text) && !text.slice(1, -1).includes(')')) text = text.slice(1, -1).trim();
  return text;
}

export const cleanDraft = (draft: ParaphraseDraft): ParaphraseDraft =>
  ({ word: squash(draft.word), paraphrase: squash(draft.paraphrase), meaning: cleanMeaning(draft.meaning) });

export type DraftProblem = 'empty' | 'not-english' | 'too-long' | 'same' | 'meaning-too-long';

export const DRAFT_PROBLEM_MESSAGE: Record<DraftProblem, string> = {
  empty: '두 표현을 모두 적어 주세요.',
  'not-english': '표현은 영어로 적어 주세요(한글은 뜻 칸에).',
  'too-long': `표현은 ${MAX_EXPRESSION}자까지 쓸 수 있어요.`,
  same: '두 표현이 같아요.',
  'meaning-too-long': `뜻은 ${MAX_MEANING}자까지 쓸 수 있어요.`
};

/** 저장할 수 있는 쌍인지 검사한다. 문제가 없으면 null */
export function checkDraft(draft: ParaphraseDraft): DraftProblem | null {
  const { word, paraphrase, meaning } = cleanDraft(draft);
  if (!word || !paraphrase) return 'empty';
  if (word.length > MAX_EXPRESSION || paraphrase.length > MAX_EXPRESSION) return 'too-long';
  if (!LATIN.test(word) || !LATIN.test(paraphrase) || HANGUL.test(word) || HANGUL.test(paraphrase)) return 'not-english';
  if (expressionKey(word) === expressionKey(paraphrase)) return 'same';
  if (meaning.length > MAX_MEANING) return 'meaning-too-long';
  return null;
}

/* ───────── 텍스트 입력 파싱 ───────── */

/** 화살표로 쓰는 기호: → ⇒ ➔ ➜ ➝ ➞ ➡ ⟶ ⟹ -> --> => = */
const ARROW = /\s*(?:[→⇒➔➜➝➞➡⟶⟹]|[-–—]+>|=+>|=)\s*/g;
/** 줄 앞 번호·글머리표: 1. 1) (1) - • * · */
const BULLET = /^\s*(?:\(?\d{1,3}[.)]\s*|[-•*·▪◦]\s+)/;
/** 화살표가 없을 때 쓰는 구분자: 띄어 쓴 하이픈 (purchase - buy). 단어 안의 하이픈(follow-up)은 아니다 */
const SPACED_DASH = /\s[-–—]\s/;

/** 바꿔 쓴 표현 뒤의 뜻을 떼어 낸다. 뜻 표시: ':' / 탭 / '(' / 띄어 쓴 하이픈 / 첫 한글 */
function splitMeaning(right: string): { paraphrase: string; meaning: string } {
  const marks = [right.search(/[:：\t(]/), right.search(SPACED_DASH), right.search(HANGUL)].filter(index => index >= 0);
  if (!marks.length) return { paraphrase: right, meaning: '' };
  const at = Math.min(...marks);
  return { paraphrase: right.slice(0, at), meaning: right.slice(at) };
}

/** 쌍 구조(구분자·영어 표현)만 보고, 뜻 길이 같은 문제는 미리보기에서 알려 준다. */
const structurallyValid = (draft: ParaphraseDraft) => {
  const problem = checkDraft(draft);
  return problem === null || problem === 'meaning-too-long';
};

/**
 * 한 줄을 쌍으로 읽는다. 알아볼 수 없으면 null.
 *  - purchase → buy : 사다, 구입하다   (화살표 →, ->, =>, = 등)
 *  - purchase → buy (사다)  /  purchase -> buy 사다  /  purchase - buy - 사다
 *  - purchase⇥buy⇥사다   (표에서 복사한 탭 구분)
 * 한 줄에 화살표가 여러 개면(두 쌍이 붙은 줄) 어디서 나눌지 몰라 null을 돌려준다.
 */
export function parseParaphraseLine(raw: string): ParaphraseDraft | null {
  const line = raw.replace(BULLET, '').trim();
  if (!line) return null;
  const pieces = line.split(ARROW);
  let draft: ParaphraseDraft | null = null;
  if (pieces.length === 2) {
    draft = { word: pieces[0], ...splitMeaning(pieces[1].trim()) };
  } else if (pieces.length === 1 && line.includes('\t')) {
    const cells = line.split('\t').map(cell => cell.trim()).filter(Boolean);
    if (cells.length >= 2) draft = { word: cells[0], paraphrase: cells[1], meaning: cells.slice(2).join(', ') };
  } else if (pieces.length === 1) {
    const dash = line.search(SPACED_DASH);
    if (dash > 0) draft = { word: line.slice(0, dash), ...splitMeaning(line.slice(dash + 3).trim()) };
  }
  if (!draft) return null;
  const clean = cleanDraft(draft);
  return structurallyValid(clean) ? clean : null;
}

export interface ParaphraseParseResult {
  items: (ParaphraseDraft & { line: number })[];
  /** 알아볼 수 없는 줄 번호 (1부터) */
  invalidLines: number[];
}

/**
 * 여러 줄을 읽는다. 뜻이 다음 줄에 따로 있으면(': 사다' 또는 한글만 있는 줄) 바로 앞 쌍의 뜻으로 붙인다.
 * 이미지 속 글자를 휴대폰 텍스트 인식으로 복사해 붙여넣으면 보통 이 모양이 된다.
 */
export function parseParaphraseText(text: string): ParaphraseParseResult {
  const result: ParaphraseParseResult = { items: [], invalidLines: [] };
  let last: (ParaphraseDraft & { line: number }) | null = null;
  text.split(/\r\n|\r|\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const meaningOnly = (/^[:：]/.test(trimmed) || (HANGUL.test(trimmed) && !LATIN.test(trimmed))) && trimmed.split(ARROW).length === 1;
    if (meaningOnly) {
      if (last && !last.meaning) last.meaning = cleanMeaning(trimmed);
      else result.invalidLines.push(index + 1);
      return;
    }
    const draft = parseParaphraseLine(line);
    if (draft) {
      last = { ...draft, line: index + 1 };
      result.items.push(last);
    } else {
      last = null;
      result.invalidLines.push(index + 1);
    }
  });
  return result;
}

/* ───────── 객관식 문제 ───────── */

/**
 * 쌍을 이어 같은 뜻 묶음을 만든다. submit → hand in, hand in → turn in 이면 submit·hand in·turn in 이 한 묶음.
 * @returns 표현 키 → 묶음 번호
 */
export function synonymGroups(pairs: readonly Pick<Paraphrase, 'word' | 'paraphrase'>[]): Map<string, number> {
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parent.get(root) !== root) root = parent.get(root)!;
    for (let node = key; node !== root;) {
      const next = parent.get(node)!;
      parent.set(node, root);
      node = next;
    }
    return root;
  };
  for (const pair of pairs) {
    const a = expressionKey(pair.word);
    const b = expressionKey(pair.paraphrase);
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootA, rootB);
  }
  const ids = new Map<string, number>();
  const groups = new Map<string, number>();
  for (const key of parent.keys()) {
    const root = find(key);
    if (!ids.has(root)) ids.set(root, ids.size);
    groups.set(key, ids.get(root)!);
  }
  return groups;
}

/** 뜻을 쉼표 등으로 나눈 낱낱의 뜻. 띄어쓰기는 무시한다('잡아 두다' = '잡아두다'). */
export function meaningSenses(meaning: string): Set<string> {
  return new Set(meaning.split(/[,，;；/·・]/).map(sense => sense.replace(/[\s()]/g, '')).filter(Boolean));
}

export type ParaphraseQuestionDirection = 'forward' | 'backward';

export interface ParaphraseOption {
  /** 보기 글: 원래 → 바꿔 쓴 문제면 바꿔 쓴 표현, 반대 방향이면 원래 표현 */
  text: string;
  /** 이 보기와 짝인 표현 (답한 뒤 보여 준다) */
  partner: string;
  meaning: string;
}

export interface ParaphraseQuestion {
  pairId: string;
  word: string;
  paraphrase: string;
  meaning: string;
  direction: ParaphraseQuestionDirection;
  /** 문제로 보여 줄 표현 (보기의 짝) */
  prompt: string;
  options: ParaphraseOption[];
  answerIndex: number;
}

export interface BuildOptions {
  /** 오답 보기를 먼저 고를 쌍 (보통 출제 범위인 세트) */
  candidates: readonly Paraphrase[];
  /** candidates로 보기가 모자랄 때 채울 쌍 (보통 모든 세트) */
  fallback?: readonly Paraphrase[];
  direction: ParaphraseQuestionDirection;
  /** 오답 보기 수. 후보가 모자라면 있는 만큼만 쓴다 */
  distractorCount: number;
  rng?: Rng;
  /** synonymGroups 결과. 모든 세트의 쌍으로 만들어 넘기면 세트를 넘나드는 이어진 표현도 걸러진다 */
  groups?: Map<string, number>;
}

/**
 * 문제 하나를 만든다. 정답이 둘이 되지 않도록 다음 쌍은 오답 보기에서 뺀다.
 *  - 정답과 같은 뜻 묶음 (submit → hand in 문제에 hand in → turn in 의 turn in)
 *  - 뜻이 하나라도 겹치는 쌍 (vacant → empty '비어 있는' 문제에 unoccupied → available '비어 있는')
 *  - 문제 표현·정답과 같은 글, 이미 고른 보기와 같은 글
 */
export function buildParaphraseQuestion(target: Paraphrase, { candidates, fallback = [], direction, distractorCount, rng = Math.random, groups }: BuildOptions): ParaphraseQuestion {
  const forward = direction === 'forward';
  const textOf = (pair: Paraphrase) => (forward ? pair.paraphrase : pair.word);
  const partnerOf = (pair: Paraphrase) => (forward ? pair.word : pair.paraphrase);
  const groupOf = groups ?? synonymGroups([target, ...candidates, ...fallback]);
  const targetGroup = groupOf.get(expressionKey(target.word));
  const senses = meaningSenses(target.meaning);
  const seen = new Set([expressionKey(target.word), expressionKey(target.paraphrase)]);
  const distractors: ParaphraseOption[] = [];
  for (const pair of [...shuffle(candidates, rng), ...shuffle(fallback, rng)]) {
    if (distractors.length >= distractorCount) break;
    if (pair.id === target.id) continue;
    const key = expressionKey(textOf(pair));
    if (seen.has(key)) continue;
    if (targetGroup !== undefined && (groupOf.get(key) === targetGroup || groupOf.get(expressionKey(partnerOf(pair))) === targetGroup)) continue;
    if ([...meaningSenses(pair.meaning)].some(sense => senses.has(sense))) continue;
    seen.add(key);
    distractors.push({ text: textOf(pair), partner: partnerOf(pair), meaning: pair.meaning });
  }
  const correct: ParaphraseOption = { text: textOf(target), partner: partnerOf(target), meaning: target.meaning };
  const options = shuffle([correct, ...distractors], rng);
  return {
    pairId: target.id,
    word: target.word,
    paraphrase: target.paraphrase,
    meaning: target.meaning,
    direction,
    prompt: partnerOf(target),
    options,
    answerIndex: options.indexOf(correct)
  };
}

export function buildParaphraseQuestions(targets: readonly Paraphrase[], options: Omit<BuildOptions, 'direction'> & { direction: ParaphraseDirection }): ParaphraseQuestion[] {
  const rng = options.rng ?? Math.random;
  const groups = options.groups ?? synonymGroups([...targets, ...options.candidates, ...(options.fallback ?? [])]);
  return targets.map(pair => buildParaphraseQuestion(pair, {
    ...options,
    rng,
    groups,
    direction: options.direction === 'mixed' ? (rng() < 0.5 ? 'forward' : 'backward') : options.direction
  }));
}
