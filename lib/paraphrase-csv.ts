import { UTF8_BOM, parseCsv, toCsv } from './csv';
import { DRAFT_PROBLEM_MESSAGE, checkDraft, cleanDraft, type ParaphraseDraft } from './paraphrase';
import { toDateStr } from './srs';

/**
 * 패러프레이징 쌍 CSV. 열: set(세트 이름), word(원래 표현), paraphrase(바꿔 쓴 표현), meaning(뜻).
 *  - 첫 줄이 머리글이면 열 이름으로 열을 찾는다. 순서는 상관없고 한국어 이름('세트', '원래 표현', '바꿔 쓴 표현', '뜻' 등)도 된다.
 *  - 머리글이 없으면 '원래 표현, 바꿔 쓴 표현, 뜻' 순서로 읽는다. 뜻 안의 쉼표를 큰따옴표로 감싸지 않았어도 남은 칸을 뜻으로 붙인다.
 *  - 세트 칸이 비어 있으면 가져올 때 정한 세트(지금 보고 있는 세트, 전체 화면이면 파일 이름)에 넣는다.
 * 단어 백업 CSV(vocab-*.csv)와는 다른 파일이다. 학습 기록은 넣지 않는다.
 */

export const PARAPHRASE_CSV_COLUMNS = ['set', 'word', 'paraphrase', 'meaning'] as const;
export type ParaphraseCsvColumn = (typeof PARAPHRASE_CSV_COLUMNS)[number];

export interface ParaphraseCsvRecord extends ParaphraseDraft {
  /** 세트 이름. 비어 있으면 가져올 때 정한 세트 */
  set: string;
}

export interface ParaphraseCsvIssue {
  /** 파일의 줄 번호 (1부터) */
  line: number;
  message: string;
}

export interface ParaphraseCsvParseResult {
  records: (ParaphraseCsvRecord & { line: number })[];
  issues: ParaphraseCsvIssue[];
}

/** 머리글 이름 비교: 괄호 안 설명·공백·밑줄·하이픈을 무시하고 소문자로 ('원래 표현(word)' = '원래표현') */
const headerKey = (cell: string) => cell.replace(/\(.*?\)/g, '').replace(/[\s_\-]/g, '').toLowerCase();

const ALIASES: Record<ParaphraseCsvColumn, string[]> = {
  set: ['set', 'set name', 'set_name', '세트', '세트 이름', '세트명', 'folder', '단어장'],
  word: ['word', 'original', 'expression', '원래 표현', '원래', '표현', '단어', '원문'],
  paraphrase: ['paraphrase', 'paraphrasing', 'paraphrased', 'synonym', '바꿔 쓴 표현', '바꾼 표현', '패러프레이징', '패러프레이즈', '동의어', '유의어'],
  meaning: ['meaning', 'meanings', '뜻', '의미', '한국어 뜻', '한국어', '해석']
};

const COLUMN_OF = new Map<string, ParaphraseCsvColumn>(
  PARAPHRASE_CSV_COLUMNS.flatMap(column => ALIASES[column].map(alias => [headerKey(alias), column] as const))
);

export const MISSING_COLUMNS_MESSAGE = "머리글에 원래 표현(word)과 바꿔 쓴 표현(paraphrase) 열이 있어야 해요. 단어 백업 CSV는 '백업' 화면에서 가져와 주세요.";

/** 첫 줄이 머리글이면 열 위치를 돌려준다. 이름을 아는 열이 둘 이상이어야 머리글로 본다(표현 하나가 우연히 'set'이어도 데이터로 읽도록). */
function readHeader(cells: string[]): Partial<Record<ParaphraseCsvColumn, number>> | null {
  const columns: Partial<Record<ParaphraseCsvColumn, number>> = {};
  cells.forEach((cell, index) => {
    const column = COLUMN_OF.get(headerKey(cell));
    if (column && columns[column] === undefined) columns[column] = index;
  });
  return Object.keys(columns).length >= 2 ? columns : null;
}

const joinMeaning = (cells: (string | undefined)[]) => cells.map(cell => (cell ?? '').trim()).filter(Boolean).join(', ');

export function parseParaphraseCsv(text: string): ParaphraseCsvParseResult {
  const rows = parseCsv(text.startsWith(UTF8_BOM) ? text.slice(UTF8_BOM.length) : text);
  const result: ParaphraseCsvParseResult = { records: [], issues: [] };
  if (!rows.length) {
    result.issues.push({ line: 1, message: '빈 파일이에요.' });
    return result;
  }
  const header = readHeader(rows[0].cells);
  if (header && (header.word === undefined || header.paraphrase === undefined)) {
    result.issues.push({ line: rows[0].line, message: MISSING_COLUMNS_MESSAGE });
    return result;
  }
  const width = rows[0].cells.length;
  for (const { cells, line } of header ? rows.slice(1) : rows) {
    if (cells.every(cell => !cell.trim())) continue;
    let record: ParaphraseCsvRecord;
    if (header) {
      const at = (column: ParaphraseCsvColumn) => (header[column] === undefined ? '' : cells[header[column]!] ?? '');
      // 뜻이 마지막 열이면, 큰따옴표 없이 쉼표가 들어가 칸이 늘어난 경우 남은 칸도 뜻으로 붙인다.
      const extra = header.meaning === width - 1 ? cells.slice(width) : [];
      record = { set: at('set'), word: at('word'), paraphrase: at('paraphrase'), meaning: joinMeaning([at('meaning'), ...extra]) };
    } else {
      record = { set: '', word: cells[0] ?? '', paraphrase: cells[1] ?? '', meaning: joinMeaning(cells.slice(2)) };
    }
    const problem = checkDraft(record);
    if (problem) {
      result.issues.push({ line, message: DRAFT_PROBLEM_MESSAGE[problem] });
      continue;
    }
    result.records.push({ ...cleanDraft(record), set: record.set.trim(), line });
  }
  return result;
}

/** UTF-8 BOM 포함(엑셀 한글 깨짐 방지) RFC 4180 CSV. 머리글: set,word,paraphrase,meaning */
export function paraphrasesToCsv(records: readonly ParaphraseCsvRecord[]): string {
  return UTF8_BOM + toCsv([[...PARAPHRASE_CSV_COLUMNS], ...records.map(record => [record.set, record.word, record.paraphrase, record.meaning])]);
}

/** 파일 이름에 쓸 수 없는 글자를 '_'로 바꾼다. */
const fileSafe = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();

/** paraphrases-2026-12-07.csv, 세트 하나면 paraphrases-<세트 이름>-2026-12-07.csv */
export const paraphraseCsvFileName = (set: { name: string } | null, now = new Date()) =>
  `paraphrases-${set ? `${fileSafe(set.name)}-` : ''}${toDateStr(now)}.csv`;
