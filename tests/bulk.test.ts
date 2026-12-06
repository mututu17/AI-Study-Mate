import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { extractWords, sanitizeExtracted } from '@/lib/gemini';
import { AI_CHUNK_CHARS, bulkAdd } from '@/storage/bulk';
import { db } from '@/storage/db';
import { setSetting } from '@/storage/settings';
import { addWord } from '@/storage/words';

const F = { newFolderName: '테스트 단어장' };

const jsonResponse = (value: unknown) => new Response(JSON.stringify({
  candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }]
}), { status: 200 });

/** 프롬프트의 """ 안 텍스트에서 영어 단어를 뽑아 '<단어> 뜻'으로 돌려주는 가짜 Gemini */
const fakeGemini = () => vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
  const prompt: string = JSON.parse(String(init?.body)).contents[0].parts[0].text;
  const text = prompt.split('"""')[1];
  const words = [...new Set(text.match(/[A-Za-z]+/g) ?? [])];
  return jsonResponse(words.map(word => ({ word, meaning: `${word} 뜻` })));
});

const promptOf = (fetchImpl: ReturnType<typeof vi.fn>, call = 0) =>
  JSON.parse(String((fetchImpl.mock.calls[call] as unknown as [string, RequestInit])[1].body)).contents[0].parts[0].text as string;

describe('Gemini 단어 정리', () => {
  it('배열 스키마로 요청하고, 입력 텍스트를 프롬프트에 넣는다', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse([{ word: 'revenue', meaning: '수익' }]));
    const result = await extractWords({ apiKey: 'test-key', model: 'gemini-test', text: 'revenue budget', fetchImpl });
    expect(result).toEqual({ pairs: [{ word: 'revenue', meaning: '수익' }], dropped: 0 });
    const body = JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.generationConfig.responseSchema.type).toBe('ARRAY');
    expect(body.contents[0].parts[0].text).toContain('"""\nrevenue budget\n"""');
  });

  it('입력에 없는 단어, 한글 뜻이 없는 항목, 중복은 뺀다', () => {
    const result = sanitizeExtracted([
      { word: 'Revenue', meaning: '수익' },
      { word: 'revenue', meaning: '수입' },
      { word: 'carry  out', meaning: '수행하다' },
      { word: 'act', meaning: '행동하다' },
      { word: 'budget', meaning: 'money plan' },
      { word: '예산', meaning: '예산' },
      { word: 'invoice', meaning: '' },
      'nonsense'
    ], 'Revenue contract\ncarry out budget invoice');
    expect(result.pairs).toEqual([{ word: 'Revenue', meaning: '수익' }, { word: 'carry out', meaning: '수행하다' }]);
    expect(result.dropped).toBe(5);
  });

  it('{ words: [...] } 형태도 받고, 배열이 아니면 bad-response', () => {
    expect(sanitizeExtracted({ words: [{ word: 'audit', meaning: '감사' }] }, 'audit').pairs).toHaveLength(1);
    expect(() => sanitizeExtracted({ sentence: 'x' }, 'audit')).toThrow(expect.objectContaining({ kind: 'bad-response' }));
  });
});

describe('일괄 입력 + AI 정리', () => {
  beforeEach(async () => {
    await Promise.all([db.words.clear(), db.examples.clear(), db.settings.clear(), db.folders.clear()]);
  });

  it('키가 없으면 Gemini를 부르지 않고 기존 규칙대로 저장, 형식 오류 줄은 입력칸에 남긴다', async () => {
    const fetchImpl = fakeGemini();
    const result = await bulkAdd('allocate - 할당하다\nrevenue budget\nmerger: 합병', F, { fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result).toMatchObject({ added: 2, aiEnabled: false, invalidLines: [2], remaining: 'revenue budget' });
  });

  it('형식이 맞는 줄만 있으면 Gemini를 부르지 않는다', async () => {
    await setSetting('geminiApiKey', 'test-key');
    const fetchImpl = fakeGemini();
    const result = await bulkAdd('allocate - 할당하다\nmerger: 합병', F, { fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result).toMatchObject({ added: 2, aiAdded: [], aiLines: 0, remaining: '', error: null });
  });

  it('띄어쓰기로 나열한 단어는 Gemini가 정리해 저장하고, 형식이 맞는 줄은 그대로 저장한다', async () => {
    await setSetting('geminiApiKey', 'test-key');
    await addWord('budget', '예산', F);
    const fetchImpl = fakeGemini();
    const result = await bulkAdd('allocate - 할당하다\nrevenue budget invoice\n\nnegotiate 협상하다', F, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const prompt = promptOf(fetchImpl);
    expect(prompt).toContain('revenue budget invoice\nnegotiate 협상하다');
    expect(prompt).not.toContain('allocate');
    expect(result).toMatchObject({ added: 4, skipped: 1, aiLines: 2, aiFound: 4, remaining: '', error: null });
    expect(result.aiAdded.map(item => item.word)).toEqual(['revenue', 'invoice', 'negotiate']);
    const saved = await db.words.where('wordKey').equals('allocate').first();
    expect(saved?.meaning).toBe('할당하다');
    expect((await db.words.where('wordKey').equals('budget').first())?.meaning).toBe('예산');
  });

  it('긴 입력은 나눠서 보내고 진행 상황을 알린다', async () => {
    await setSetting('geminiApiKey', 'test-key');
    const words = Array.from({ length: 400 }, (_, index) => `word${String.fromCharCode(97 + (index % 26))}${String.fromCharCode(97 + Math.floor(index / 26))}`);
    const fetchImpl = fakeGemini();
    const progress: string[] = [];
    const result = await bulkAdd(words.join(' '), F, { fetchImpl, onProgress: (done, total) => progress.push(`${done}/${total}`) });
    const calls = fetchImpl.mock.calls.length;
    expect(calls).toBeGreaterThan(1);
    expect(progress).toEqual(Array.from({ length: calls }, (_, index) => `${index + 1}/${calls}`));
    for (let call = 0; call < calls; call += 1) expect(promptOf(fetchImpl, call).split('"""')[1].trim().length).toBeLessThanOrEqual(AI_CHUNK_CHARS);
    expect(result.added).toBe(400);
  });

  it('Gemini가 실패하면 형식이 맞는 줄은 저장하고, 정리하지 못한 줄은 입력칸에 남긴다', async () => {
    await setSetting('geminiApiKey', 'test-key');
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 429 }));
    const result = await bulkAdd('allocate - 할당하다\nrevenue budget\nmerger: 합병\naudit invoice', F, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.error?.kind).toBe('quota');
    expect(result).toMatchObject({ added: 2, aiAdded: [], remaining: 'revenue budget\naudit invoice' });
    expect(await db.words.count()).toBe(2);
  });

  it('지어낸 단어는 저장하지 않는다', async () => {
    await setSetting('geminiApiKey', 'test-key');
    const fetchImpl = vi.fn(async () => jsonResponse([{ word: 'revenue', meaning: '수익' }, { word: 'profit', meaning: '이익' }]));
    const result = await bulkAdd('revenue', F, { fetchImpl });
    expect(result).toMatchObject({ added: 1, dropped: 1 });
    expect(await db.words.where('wordKey').equals('profit').count()).toBe(0);
  });
});
