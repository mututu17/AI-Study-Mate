/** RFC 4180 CSV: 쉼표·큰따옴표·줄바꿈이 있는 칸은 큰따옴표로 감싸고, 줄 끝은 CRLF */

export const UTF8_BOM = '﻿';

export function escapeCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: (string | number)[][]): string {
  return rows.map(row => row.map(escapeCell).join(',')).join('\r\n') + '\r\n';
}

export interface CsvRow {
  cells: string[];
  /** 이 행이 시작하는 파일의 줄 번호 (1부터). 칸 안에 줄바꿈이 있어도 시작 줄을 가리킨다 */
  line: number;
}

/** CSV 문자열을 행 단위로 나눈다. 완전히 빈 줄은 건너뛴다. */
export function parseCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let rowStart = 1;
  let i = 0;

  const endRow = () => {
    cells.push(cell);
    if (!(cells.length === 1 && cells[0] === '')) rows.push({ cells, line: rowStart });
    cells = [];
    cell = '';
  };

  while (i < text.length) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false; i += 1; continue;
      }
      if (char === '\n' || (char === '\r' && text[i + 1] !== '\n')) line += 1;
      cell += char; i += 1; continue;
    }
    if (char === '"' && cell === '') { quoted = true; i += 1; continue; }
    if (char === ',') { cells.push(cell); cell = ''; i += 1; continue; }
    if (char === '\r' || char === '\n') {
      endRow();
      i += char === '\r' && text[i + 1] === '\n' ? 2 : 1;
      line += 1;
      rowStart = line;
      continue;
    }
    cell += char; i += 1;
  }
  if (cell !== '' || cells.length) endRow();
  return rows;
}

/** UTF-8로 읽고, 깨지면(올바른 UTF-8이 아니면) EUC-KR로 다시 읽는다. */
export function decodeText(bytes: ArrayBuffer | Uint8Array): { text: string; encoding: 'utf-8' | 'euc-kr' } {
  const strip = (text: string) => text.replace(/^﻿/, '');
  try {
    return { text: strip(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), encoding: 'utf-8' };
  } catch {
    return { text: strip(new TextDecoder('euc-kr').decode(bytes)), encoding: 'euc-kr' };
  }
}
