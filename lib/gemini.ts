/**
 * Gemini API 호출 (백엔드 없이 브라우저에서 직접).
 * API 키는 코드·저장소·빌드 결과물에 넣지 않고, 사용자가 설정 화면에서 입력한 값만 쓴다.
 */

export type GeminiErrorKind = 'no-key' | 'auth' | 'quota' | 'network' | 'timeout' | 'model' | 'server' | 'bad-response' | 'duplicate' | 'other';

export class GeminiError extends Error {
  constructor(public kind: GeminiErrorKind, message: string) {
    super(message);
    this.name = 'GeminiError';
  }
}

export interface GeneratedExample {
  sentence: string;
  translation: string;
}

interface RequestOptions {
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface GenerateOptions extends RequestOptions {
  word: string;
  meaning: string;
  /** 이미 저장된 예문 (겹치지 않게 프롬프트에 넣는다) */
  existing: string[];
}

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export function buildPrompt(word: string, meaning: string, existing: string[]): string {
  const list = existing.length ? existing.slice(-10).map((sentence, index) => `${index + 1}. ${sentence}`).join('\n') : '(없음)';
  return `영단어 '${word}'(뜻: ${meaning})를 사용한 토익 수준의 자연스러운 영어 예문 1개와 한국어 번역을 JSON으로 출력. ` +
    `형식: {"sentence": "영어 예문", "translation": "한국어 번역"}. 기존 예문과 겹치지 않게:\n${list}`;
}

export const normalizeSentence = (sentence: string) => sentence.replace(/\s+/g, ' ').trim().toLowerCase();

function errorFromResponse(status: number, data: unknown, model: string): GeminiError {
  const detail = JSON.stringify((data as { error?: unknown } | null)?.error ?? '');
  if (status === 401 || status === 403 || (status === 400 && /API_KEY_INVALID|API key/i.test(detail))) {
    return new GeminiError('auth', 'Gemini API 키가 올바르지 않거나 이 사이트에서 쓸 권한이 없어요. 설정에서 키를 확인해 주세요. (Google AI Studio에서 허용 도메인을 제한했다면 이 사이트 주소가 들어 있는지도 확인하세요.)');
  }
  if (status === 429) {
    return new GeminiError('quota', 'Gemini 사용량 한도를 넘었어요. 잠시 후 다시 시도하거나 Google AI Studio에서 사용량을 확인해 주세요.');
  }
  if (status === 404) {
    return new GeminiError('model', `'${model}' 모델을 찾을 수 없어요. 설정에서 모델명을 확인해 주세요.`);
  }
  if (status >= 500) {
    return new GeminiError('server', `Gemini 서버에 일시적인 문제가 있어요 (HTTP ${status}). 잠시 후 다시 시도해 주세요.`);
  }
  return new GeminiError('other', `Gemini 요청이 거부됐어요 (HTTP ${status}). 설정의 모델명과 키를 확인해 주세요.`);
}

/** Gemini에 JSON 응답을 요청하고 파싱한 값을 돌려준다. 실패는 종류별 GeminiError로 바꾼다. */
async function requestJson({ apiKey, model, fetchImpl = fetch, timeoutMs = 30_000 }: RequestOptions, prompt: string, responseSchema: object, temperature: number): Promise<unknown> {
  const key = apiKey.trim();
  if (!key) throw new GeminiError('no-key', '설정에서 Gemini API 키를 입력하세요.');
  const modelName = model.trim().replace(/^models\//, '');

  let response: Response;
  try {
    response = await fetchImpl(`${ENDPOINT}/${encodeURIComponent(modelName)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema, temperature }
      })
    });
  } catch (cause) {
    if (cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError')) {
      throw new GeminiError('timeout', 'Gemini 응답이 너무 오래 걸려요. 잠시 후 다시 시도해 주세요.');
    }
    throw new GeminiError('network', '네트워크에 연결하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.');
  }

  let data: unknown = null;
  try { data = await response.json(); } catch { /* 본문이 JSON이 아닐 수 있다 */ }
  if (!response.ok) throw errorFromResponse(response.status, data, modelName);

  const parts = (data as { candidates?: { content?: { parts?: { text?: string }[] } }[] })?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map(part => part.text ?? '').join('').trim();
  try {
    return JSON.parse(text);
  } catch {
    throw new GeminiError('bad-response', 'Gemini 응답을 읽지 못했어요. 다시 시도해 주세요.');
  }
}

const EXAMPLE_SCHEMA = {
  type: 'OBJECT',
  properties: { sentence: { type: 'STRING' }, translation: { type: 'STRING' } },
  required: ['sentence', 'translation']
};

export async function generateExample(options: GenerateOptions): Promise<GeneratedExample> {
  const parsed = await requestJson(options, buildPrompt(options.word, options.meaning, options.existing), EXAMPLE_SCHEMA, 0.9) as Partial<GeneratedExample> | null;
  const sentence = typeof parsed?.sentence === 'string' ? parsed.sentence.trim() : '';
  const translation = typeof parsed?.translation === 'string' ? parsed.translation.trim() : '';
  if (sentence && translation) return { sentence, translation };
  throw new GeminiError('bad-response', 'Gemini 응답을 읽지 못했어요. 다시 시도해 주세요.');
}

/* ───────── 일괄 입력 정리: 형식이 제각각인 텍스트에서 단어·뜻 뽑기 ───────── */

export interface ExtractOptions extends RequestOptions {
  /** 형식을 알아보지 못한 줄들 */
  text: string;
}

export interface ExtractedWords {
  pairs: { word: string; meaning: string }[];
  /** 입력에 없는 단어, 한글 뜻이 없는 항목 등 걸러 낸 개수 */
  dropped: number;
}

export function buildExtractPrompt(text: string): string {
  return '다음은 사용자가 영단어장에 넣으려고 붙여넣은 텍스트입니다. 형식이 제각각이고, 단어만 띄어쓰기로 나열했을 수도 있습니다.\n' +
    '텍스트에서 영어 단어와 숙어를 찾아 한국어 뜻과 짝지어 JSON 배열로 출력하세요.\n' +
    '규칙:\n' +
    '- 텍스트에 그 단어의 한국어 뜻이 함께 적혀 있으면 그 뜻을 그대로 쓰세요.\n' +
    '- 뜻이 없으면 토익에서 자주 쓰이는 한국어 뜻을 1~3개, 쉼표로 구분해 짧게 쓰세요.\n' +
    "- 'carry out', 'in charge of'처럼 함께 쓰인 숙어는 하나로 묶으세요.\n" +
    '- 단어는 텍스트에 적힌 철자 그대로 쓰고, 텍스트에 없는 단어는 만들지 마세요.\n' +
    '- 번호, 기호, 영어 단어가 아닌 내용은 무시하고, 같은 단어는 한 번만 넣으세요.\n' +
    '형식: [{"word": "영어 단어", "meaning": "한국어 뜻"}]\n' +
    '텍스트:\n"""\n' + text + '\n"""';
}

const EXTRACT_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: { word: { type: 'STRING' }, meaning: { type: 'STRING' } },
    required: ['word', 'meaning']
  }
};

const HANGUL = /[ㄱ-ㆎ가-힣]/;
const squash = (value: string) => value.replace(/\s+/g, ' ').trim();
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Gemini 응답을 검증한다. 입력 텍스트에 없는 단어(지어낸 단어), 한글 뜻이 없는 항목, 너무 긴 항목은 뺀다.
 */
export function sanitizeExtracted(raw: unknown, sourceText: string): ExtractedWords {
  const list = Array.isArray(raw) ? raw : Array.isArray((raw as { words?: unknown } | null)?.words) ? (raw as { words: unknown[] }).words : null;
  if (!list) throw new GeminiError('bad-response', 'Gemini 응답을 읽지 못했어요. 다시 시도해 주세요.');
  const source = squash(sourceText).toLowerCase();
  const seen = new Set<string>();
  const result: ExtractedWords = { pairs: [], dropped: 0 };
  for (const item of list) {
    const entry = item as { word?: unknown; meaning?: unknown } | null;
    const word = typeof entry?.word === 'string' ? squash(entry.word) : '';
    const meaning = typeof entry?.meaning === 'string' ? squash(entry.meaning) : '';
    const key = word.toLowerCase();
    if (key && seen.has(key)) continue;
    const inSource = key && new RegExp(`(^|[^a-z])${escapeRegExp(key)}($|[^a-z])`).test(source);
    if (!inSource || !/[a-z]/i.test(word) || HANGUL.test(word) || word.length > 60 || !HANGUL.test(meaning) || meaning.length > 200) {
      result.dropped += 1;
      continue;
    }
    seen.add(key);
    result.pairs.push({ word, meaning });
  }
  return result;
}

export async function extractWords(options: ExtractOptions): Promise<ExtractedWords> {
  const raw = await requestJson({ ...options, timeoutMs: options.timeoutMs ?? 60_000 },buildExtractPrompt(options.text), EXTRACT_SCHEMA, 0.2);
  return sanitizeExtracted(raw, options.text);
}
