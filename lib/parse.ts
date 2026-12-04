/**
 * 일괄 입력 한 줄을 "단어 / 뜻"으로 나눈다.
 * 구분자 우선순위: 탭 → - → : → 쉼표. 한 줄에서 처음 찾은 구분자 하나만 쓴다(뜻 안의 쉼표 등은 그대로).
 * 보정 규칙
 *  - 영어 글자 사이의 하이픈(e-mail, well-known)은 구분자로 보지 않는다.
 *  - 구분자 왼쪽(단어 쪽)에 한글이 있으면 그 위치는 건너뛴다. 예: "allocate: 할당-하다"는 : 에서 나눈다.
 *    그런 위치밖에 없으면 우선순위상 첫 위치에서 나눈다.
 */
const SEPARATORS = ['\t', '-', ':', ','] as const;
const HANGUL = /[ㄱ-ㆎ가-힣]/;
const ASCII_LETTER = /[A-Za-z]/;

function candidates(line: string, separator: string): number[] {
  const positions: number[] = [];
  for (let index = line.indexOf(separator); index !== -1; index = line.indexOf(separator, index + 1)) {
    if (separator === '-' && ASCII_LETTER.test(line[index - 1] ?? '') && ASCII_LETTER.test(line[index + 1] ?? '')) continue;
    positions.push(index);
  }
  return positions;
}

function splitAt(line: string, index: number) {
  const word = line.slice(0, index).trim();
  const meaning = line.slice(index + 1).trim();
  return word && meaning ? { word, meaning } : null;
}

export function parseLine(raw: string): { word: string; meaning: string } | null {
  const line = raw.trim();
  if (!line) return null;
  let fallback: { word: string; meaning: string } | null = null;
  for (const separator of SEPARATORS) {
    for (const index of candidates(line, separator)) {
      const pair = splitAt(line, index);
      if (!pair) continue;
      if (!HANGUL.test(pair.word)) return pair;
      fallback ??= pair;
    }
  }
  return fallback;
}

export interface BulkParseResult {
  pairs: { word: string; meaning: string; line: number }[];
  /** 형식을 알아볼 수 없는 줄 번호(1부터) */
  invalidLines: number[];
}

export function parseBulk(text: string): BulkParseResult {
  const result: BulkParseResult = { pairs: [], invalidLines: [] };
  text.split(/\r\n|\r|\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const pair = parseLine(line);
    if (pair) result.pairs.push({ ...pair, line: index + 1 });
    else result.invalidLines.push(index + 1);
  });
  return result;
}

export interface BulkPlan {
  /** 형식이 분명해 바로 저장할 줄 (영어 단어 + 한글 뜻) */
  pairs: { word: string; meaning: string; line: number }[];
  /** 형식이 맞지 않거나 애매해서 AI에 맡길 줄 (단어만 나열, 구분자 없음, 뜻에 한글이 없음 등) */
  unclear: { line: number; text: string }[];
}

/** AI 정리를 쓸 수 있을 때의 분류. 형식이 분명한 줄만 바로 저장하고 나머지는 AI에 맡긴다. */
export function planBulk(text: string): BulkPlan {
  const plan: BulkPlan = { pairs: [], unclear: [] };
  text.split(/\r\n|\r|\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const pair = parseLine(line);
    if (pair && HANGUL.test(pair.meaning) && !HANGUL.test(pair.word)) plan.pairs.push({ ...pair, line: index + 1 });
    else plan.unclear.push({ line: index + 1, text: line.trim() });
  });
  return plan;
}

export interface LineChunk {
  text: string;
  /** 이 묶음에 들어간 원래 줄 번호 */
  lines: number[];
}

/** 한 번에 보낼 분량(글자 수)으로 줄을 묶는다. 한 줄이 너무 길면 공백에서 나눈다. */
export function chunkLines(lines: { line: number; text: string }[], maxChars: number): LineChunk[] {
  const chunks: LineChunk[] = [];
  let current: LineChunk = { text: '', lines: [] };
  const flush = () => { if (current.text) chunks.push(current); current = { text: '', lines: [] }; };
  for (const { line, text } of lines) {
    for (const piece of splitLong(text, maxChars)) {
      if (current.text && current.text.length + 1 + piece.length > maxChars) flush();
      current.text = current.text ? `${current.text}\n${piece}` : piece;
      if (!current.lines.includes(line)) current.lines.push(line);
    }
  }
  flush();
  return chunks;
}

function splitLong(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const pieces: string[] = [];
  let current = '';
  for (const token of text.split(/\s+/)) {
    for (let start = 0; start < token.length; start += maxChars) {
      const part = token.slice(start, start + maxChars);
      if (current && current.length + 1 + part.length > maxChars) { pieces.push(current); current = ''; }
      current = current ? `${current} ${part}` : part;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}
