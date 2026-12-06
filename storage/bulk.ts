import { GeminiError, extractWords } from '@/lib/gemini';
import { chunkLines, parseBulk, planBulk } from '@/lib/parse';
import type { Folder } from './db';
import type { FolderTarget } from './folders';
import { getSettings } from './settings';
import { addWords } from './words';

/** Gemini 한 번에 보낼 최대 글자 수 (응답이 잘리지 않도록 작게 나눈다) */
export const AI_CHUNK_CHARS = 1500;

export interface BulkAddResult {
  added: number;
  /** 이미 있어서 건너뛴 단어 수 */
  skipped: number;
  /** AI가 정리해 실제로 저장된 단어 */
  aiAdded: { word: string; meaning: string }[];
  /** AI에 맡긴 줄 수 */
  aiLines: number;
  /** AI가 찾은 단어 수 (중복 포함, 저장 전) */
  aiFound: number;
  /** AI 결과 중 입력에 없는 단어 등으로 뺀 개수 */
  dropped: number;
  /** 키가 없을 때 형식을 알아보지 못한 줄 번호 */
  invalidLines: number[];
  /** 처리하지 못해 입력칸에 다시 남길 텍스트 */
  remaining: string;
  /** AI 정리 중 난 오류 (오류 전까지의 결과와 형식이 맞는 줄은 저장된다) */
  error: GeminiError | null;
  /** Gemini 키가 있어 AI 정리를 쓸 수 있었는지 */
  aiEnabled: boolean;
  /** 단어를 넣은 단어장 (추가한 단어가 없으면 null) */
  folder: Folder | null;
  folderCreated: boolean;
}

interface BulkAddOptions {
  fetchImpl?: typeof fetch;
  /** AI 정리 진행 상황 (done번째 묶음을 보내는 중 / 전체 total묶음) */
  onProgress?: (done: number, total: number) => void;
}

const pickLines = (text: string, numbers: Iterable<number>) => {
  const lines = text.split(/\r\n|\r|\n/);
  return [...new Set(numbers)].sort((a, b) => a - b).map(number => lines[number - 1]).join('\n');
};

/**
 * 일괄 입력.
 * - Gemini 키가 없으면: 기존 구분자 규칙으로만 저장하고, 형식이 틀린 줄은 입력칸에 남긴다.
 * - 키가 있으면: 형식이 분명한 줄(영어 단어 + 한글 뜻)은 바로 저장하고, 나머지 줄만 Gemini로 정리해 함께 저장한다.
 */
export async function bulkAdd(text: string, target: FolderTarget, { fetchImpl, onProgress }: BulkAddOptions = {}): Promise<BulkAddResult> {
  const settings = await getSettings();
  const base: BulkAddResult = { added: 0, skipped: 0, aiAdded: [], aiLines: 0, aiFound: 0, dropped: 0, invalidLines: [], remaining: '', error: null, aiEnabled: !!settings.geminiApiKey.trim(), folder: null, folderCreated: false };

  if (!base.aiEnabled) {
    const parsed = parseBulk(text);
    const { added, skipped, folder, folderCreated } = await addWords(parsed.pairs, target);
    return { ...base, added, skipped, folder, folderCreated, invalidLines: parsed.invalidLines, remaining: pickLines(text, parsed.invalidLines) };
  }

  const plan = planBulk(text);
  const chunks = chunkLines(plan.unclear, AI_CHUNK_CHARS);
  const aiPairs: { word: string; meaning: string }[] = [];
  const failedLines: number[] = [];
  let dropped = 0;
  let error: GeminiError | null = null;

  for (let index = 0; index < chunks.length; index += 1) {
    onProgress?.(index + 1, chunks.length);
    try {
      const result = await extractWords({ apiKey: settings.geminiApiKey, model: settings.geminiModel, text: chunks[index].text, fetchImpl });
      aiPairs.push(...result.pairs);
      dropped += result.dropped;
    } catch (cause) {
      // 키·한도·네트워크 문제는 다음 묶음도 실패하므로 멈추고, 남은 줄은 입력칸에 돌려준다.
      error = cause instanceof GeminiError ? cause : new GeminiError('other', '단어를 정리하지 못했어요. 다시 시도해 주세요.');
      chunks.slice(index).forEach(chunk => failedLines.push(...chunk.lines));
      break;
    }
  }

  const { added, skipped, words, folder, folderCreated } = await addWords([...plan.pairs, ...aiPairs], target);
  const localKeys = new Set(plan.pairs.map(pair => pair.word.replace(/\s+/g, ' ').trim().toLowerCase()));
  const aiKeys = new Set(aiPairs.map(pair => pair.word.toLowerCase()));
  const aiAdded = words.filter(word => aiKeys.has(word.wordKey) && !localKeys.has(word.wordKey)).map(word => ({ word: word.word, meaning: word.meaning }));

  return { ...base, added, skipped, folder, folderCreated, aiAdded, aiLines: plan.unclear.length, aiFound: aiPairs.length, dropped, remaining: pickLines(text, failedLines), error };
}
