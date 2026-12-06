import fontkit from '@pdf-lib/fontkit';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, decodePDFRawStream, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { BackupPayload, BackupRecord } from './backup';

/**
 * PDF 내보내기·불러오기 (pdf-lib + fontkit, Noto Sans KR 서브셋 내장).
 * 사람이 읽는 표와 함께, 복원용 데이터(CSV와 같은 내용의 JSON)를
 *  1) PDF Info 사전의 /VocabData 키와
 *  2) 첨부파일 vocab.json
 * 두 곳에 넣는다.
 */

export const PDF_DATA_KEY = 'VocabData';
export const PDF_ATTACHMENT_NAME = 'vocab.json';

const PAGE = { width: 595.28, height: 841.89 }; // A4
const MARGIN = 40;
const CONTENT_WIDTH = PAGE.width - MARGIN * 2;
const COLUMNS = [
  { title: '단어', width: 120, align: 'left' },
  { title: '뜻', width: 205, align: 'left' },
  { title: '학습', width: 45, align: 'right' },
  { title: '오답', width: 45, align: 'right' },
  { title: '다음 복습일', width: CONTENT_WIDTH - 415, align: 'left' }
] as const;
const SIZE = { title: 18, meta: 8.5, header: 8.5, body: 9.5, example: 8, folder: 11 };
const LINE = { body: 13, example: 11 };
const PAD = 5;
/** 본문이 내려올 수 있는 가장 아래 위치 (쪽 번호 자리 확보) */
const BOTTOM = MARGIN + 16;
const COLOR = {
  text: rgb(0.12, 0.14, 0.22),
  muted: rgb(0.45, 0.48, 0.56),
  line: rgb(0.88, 0.89, 0.93),
  header: rgb(0.93, 0.94, 1),
  stripe: rgb(0.975, 0.978, 0.99),
  accent: rgb(0.31, 0.27, 0.9)
};

const clean = (text: string) => text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

/** 칸 너비에 맞게 줄을 나눈다. 띄어쓰기 단위로 나누고, 한 단어가 너무 길면 글자 단위로 자른다. */
export function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const width = (value: string) => font.widthOfTextAtSize(value, size);
  const lines: string[] = [];
  let current = '';
  for (const token of clean(text).split(' ')) {
    const candidate = current ? `${current} ${token}` : token;
    if (width(candidate) <= maxWidth) { current = candidate; continue; }
    if (current) lines.push(current);
    current = '';
    if (width(token) <= maxWidth) { current = token; continue; }
    for (const char of Array.from(token)) {
      if (current && width(current + char) > maxWidth) { lines.push(current); current = char; }
      else current += char;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

/** pdf-lib의 비공개 getInfoDict와 같은 동작을 공개 API로 구현 */
function infoDict(doc: PDFDocument): PDFDict {
  const existing = doc.context.lookup(doc.context.trailerInfo.Info);
  if (existing instanceof PDFDict) return existing;
  const created = doc.context.obj({});
  doc.context.trailerInfo.Info = doc.context.register(created);
  return created;
}

export async function buildPdf(payload: BackupPayload, fontBytes: ArrayBuffer | Uint8Array, options: { includeExamples: boolean }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset: true });
  const exportedAt = new Date(payload.exported_at);
  const json = JSON.stringify(payload);

  doc.setTitle(`내 단어장 (${payload.exported_at.slice(0, 10)})`);
  doc.setCreator('AI Study Mate');
  doc.setProducer('AI Study Mate (pdf-lib)');
  doc.setCreationDate(exportedAt);
  doc.setModificationDate(exportedAt);
  infoDict(doc).set(PDFName.of(PDF_DATA_KEY), PDFHexString.fromText(json));
  await doc.attach(new TextEncoder().encode(json), PDF_ATTACHMENT_NAME, {
    mimeType: 'application/json',
    description: '단어장 복원용 데이터 (AI Study Mate에서 불러오기)',
    creationDate: exportedAt,
    modificationDate: exportedAt
  });

  let page: PDFPage = doc.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - MARGIN;

  const text = (target: PDFPage, value: string, x: number, top: number, size: number, color = COLOR.text) =>
    target.drawText(value, { x, y: top - size, size, font, color });

  const drawHeaderRow = () => {
    const height = SIZE.header + PAD * 2;
    page.drawRectangle({ x: MARGIN, y: y - height, width: CONTENT_WIDTH, height, color: COLOR.header });
    let x = MARGIN;
    for (const column of COLUMNS) {
      const titleWidth = font.widthOfTextAtSize(column.title, SIZE.header);
      text(page, column.title, column.align === 'right' ? x + column.width - PAD - titleWidth : x + PAD, y - PAD, SIZE.header, COLOR.accent);
      x += column.width;
    }
    y -= height;
  };

  const newPage = () => {
    page = doc.addPage([PAGE.width, PAGE.height]);
    y = PAGE.height - MARGIN;
    drawHeaderRow();
  };

  // 제목·안내
  text(page, '내 단어장', MARGIN, y, SIZE.title);
  y -= SIZE.title + 8;
  const date = payload.exported_at.slice(0, 10);
  const folderTotal = payload.folders?.length ?? new Set(payload.words.map(record => record.folder)).size;
  text(page, `내보낸 날짜 ${date} · 단어장 ${folderTotal}개 · 단어 ${payload.words.length}개${options.includeExamples ? ' · 예문 포함' : ''}`, MARGIN, y, SIZE.meta, COLOR.muted);
  y -= SIZE.meta + 4;
  text(page, '이 PDF에는 복원용 데이터가 들어 있어 AI Study Mate의 백업 화면에서 다시 불러올 수 있어요.', MARGIN, y, SIZE.meta, COLOR.muted);
  y -= SIZE.meta + 14;
  drawHeaderRow();

  // 단어장별로 모아 제목을 단다. (내보낼 때 단어장 순서대로 정렬되어 있다)
  const folderCounts = new Map<string, number>();
  for (const record of payload.words) folderCounts.set(record.folder ?? '', (folderCounts.get(record.folder ?? '') ?? 0) + 1);
  let currentFolder: string | null | undefined;
  let stripe = 0;
  const FOLDER_HEIGHT = SIZE.folder + 12;

  payload.words.forEach((record: BackupRecord) => {
    const folderChanged = record.folder !== currentFolder && folderCounts.size > 0;
    if (folderChanged) {
      // 단어장 제목과 첫 단어 행이 다른 페이지로 갈라지지 않게 한다.
      if (y - FOLDER_HEIGHT - (SIZE.body + PAD * 2 + LINE.body) < BOTTOM) newPage();
      y -= 6;
      text(page, `${record.folder ?? '단어장 없음'} · ${folderCounts.get(record.folder ?? '')}개`, MARGIN + PAD, y, SIZE.folder, COLOR.accent);
      y -= FOLDER_HEIGHT - 6;
      page.drawLine({ start: { x: MARGIN, y: y + 3 }, end: { x: MARGIN + CONTENT_WIDTH, y: y + 3 }, thickness: 0.8, color: COLOR.accent });
      currentFolder = record.folder;
      stripe = 0;
    }
    const index = stripe++;
    const cells = [
      wrapText(record.word, font, SIZE.body, COLUMNS[0].width - PAD * 2),
      wrapText(record.meaning, font, SIZE.body, COLUMNS[1].width - PAD * 2),
      [String(record.study_count)],
      [String(record.wrong_count)],
      [record.next_review_at ?? '-']
    ];
    const exampleLines = options.includeExamples ? record.examples.flatMap(example => [
      ...wrapText(`• ${example.sentence}`, font, SIZE.example, CONTENT_WIDTH - PAD * 2 - 12).map(line => ({ line, muted: false })),
      ...(example.translation ? wrapText(example.translation, font, SIZE.example, CONTENT_WIDTH - PAD * 2 - 20).map(line => ({ line, muted: true })) : [])
    ]) : [];
    const cellHeight = Math.max(...cells.map(lines => lines.length)) * LINE.body;
    const blockHeight = cellHeight + PAD * 2;
    // 단어 행과 예문 첫 몇 줄은 같은 페이지에 두고, 나머지 예문은 줄 단위로 다음 페이지로 넘긴다.
    const keepTogether = blockHeight + Math.min(exampleLines.length, 4) * LINE.example;
    if (y - keepTogether < BOTTOM) newPage();
    if (index % 2 === 1) page.drawRectangle({ x: MARGIN, y: y - blockHeight, width: CONTENT_WIDTH, height: blockHeight, color: COLOR.stripe });

    let x = MARGIN;
    cells.forEach((lines, columnIndex) => {
      const column = COLUMNS[columnIndex];
      lines.forEach((line, lineIndex) => {
        const top = y - PAD - lineIndex * LINE.body;
        const lineWidth = font.widthOfTextAtSize(line, SIZE.body);
        text(page, line, column.align === 'right' ? x + column.width - PAD - lineWidth : x + PAD, top - 1.5, SIZE.body);
      });
      x += column.width;
    });
    y -= blockHeight;
    if (exampleLines.length) {
      for (const { line, muted } of exampleLines) {
        if (y - LINE.example < BOTTOM) newPage();
        text(page, line, MARGIN + PAD + (muted ? 20 : 12), y - 1, SIZE.example, muted ? COLOR.muted : COLOR.text);
        y -= LINE.example;
      }
      y -= PAD;
    }
    page.drawLine({ start: { x: MARGIN, y }, end: { x: MARGIN + CONTENT_WIDTH, y }, thickness: 0.5, color: COLOR.line });
  });

  if (!payload.words.length) text(page, '저장된 단어가 없어요.', MARGIN + PAD, y - PAD, SIZE.body, COLOR.muted);

  const pages = doc.getPages();
  pages.forEach((target, index) => {
    const label = `${index + 1} / ${pages.length}`;
    text(target, label, (PAGE.width - font.widthOfTextAtSize(label, SIZE.meta)) / 2, MARGIN - 8, SIZE.meta, COLOR.muted);
  });

  return doc.save();
}

const decodeName = (value: unknown) => (value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : null);

/** 첨부파일 이름 트리(/Names /EmbeddedFiles)에서 파일 내용을 찾는다. */
function findAttachment(doc: PDFDocument, fileName: string): Uint8Array | null {
  const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const root = names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
  const visit = (node: PDFDict | undefined, depth: number): Uint8Array | null => {
    if (!node || depth > 20) return null;
    const entries = node.lookupMaybe(PDFName.of('Names'), PDFArray);
    for (let i = 0; entries && i + 1 < entries.size(); i += 2) {
      const spec = entries.lookup(i + 1);
      if (!(spec instanceof PDFDict)) continue;
      const name = decodeName(entries.lookup(i)) ?? decodeName(spec.lookup(PDFName.of('UF'))) ?? decodeName(spec.lookup(PDFName.of('F')));
      if (name !== fileName) continue;
      const stream = spec.lookupMaybe(PDFName.of('EF'), PDFDict)?.lookup(PDFName.of('F'));
      if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
    }
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
    for (let i = 0; kids && i < kids.size(); i++) {
      const kid = kids.lookup(i);
      const found = kid instanceof PDFDict ? visit(kid, depth + 1) : null;
      if (found) return found;
    }
    return null;
  };
  return visit(root, 0);
}

/**
 * 이 앱이 내보낸 PDF에서 복원용 JSON을 꺼낸다.
 * /VocabData를 먼저 읽고, 없거나 깨졌으면 첨부 vocab.json을 찾는다. 둘 다 없으면 null.
 */
export async function readPdfPayload(bytes: ArrayBuffer | Uint8Array): Promise<unknown | null> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
  const info = doc.context.lookup(doc.context.trailerInfo.Info);
  if (info instanceof PDFDict) {
    const value = decodeName(info.lookup(PDFName.of(PDF_DATA_KEY)));
    if (value) {
      try { return JSON.parse(value); } catch { /* 첨부파일로 재시도 */ }
    }
  }
  const attachment = findAttachment(doc, PDF_ATTACHMENT_NAME);
  if (attachment) {
    try { return JSON.parse(new TextDecoder().decode(attachment)); } catch { /* 이 앱의 파일이 아님 */ }
  }
  return null;
}
