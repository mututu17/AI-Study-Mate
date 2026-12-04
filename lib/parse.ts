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
