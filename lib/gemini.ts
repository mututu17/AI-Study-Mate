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

export interface GenerateOptions {
  apiKey: string;
  model: string;
  word: string;
  meaning: string;
  /** 이미 저장된 예문 (겹치지 않게 프롬프트에 넣는다) */
  existing: string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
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

export async function generateExample({ apiKey, model, word, meaning, existing, fetchImpl = fetch, timeoutMs = 30_000 }: GenerateOptions): Promise<GeneratedExample> {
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
        contents: [{ role: 'user', parts: [{ text: buildPrompt(word, meaning, existing) }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: { sentence: { type: 'STRING' }, translation: { type: 'STRING' } },
            required: ['sentence', 'translation']
          },
          temperature: 0.9
        }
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
    const parsed = JSON.parse(text) as Partial<GeneratedExample>;
    const sentence = typeof parsed.sentence === 'string' ? parsed.sentence.trim() : '';
    const translation = typeof parsed.translation === 'string' ? parsed.translation.trim() : '';
    if (sentence && translation) return { sentence, translation };
  } catch { /* 아래에서 처리 */ }
  throw new GeminiError('bad-response', 'Gemini 응답을 읽지 못했어요. 다시 시도해 주세요.');
}
