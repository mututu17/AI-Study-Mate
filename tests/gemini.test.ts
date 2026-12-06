import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GeminiError, generateExample } from '@/lib/gemini';
import { db } from '@/storage/db';
import { ensureExample, generateAndSaveExample } from '@/storage/examples';
import { setSetting } from '@/storage/settings';
import { addWord } from '@/storage/words';

const F = { newFolderName: '테스트 단어장' };

const okResponse = (sentence: string, translation = '번역') => new Response(JSON.stringify({
  candidates: [{ content: { parts: [{ text: JSON.stringify({ sentence, translation }) }] } }]
}), { status: 200 });

const options = { apiKey: 'test-key', model: 'gemini-test', word: 'allocate', meaning: '할당하다', existing: [] };

describe('Gemini 호출', () => {
  it('엔드포인트·헤더·JSON 응답 형식', async () => {
    const fetchImpl = vi.fn(async () => okResponse('We allocate funds.'));
    const result = await generateExample({ ...options, fetchImpl });
    expect(result).toEqual({ sentence: 'We allocate funds.', translation: '번역' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');
    const body = JSON.parse(String(init.body));
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.contents[0].parts[0].text).toContain("영단어 'allocate'(뜻: 할당하다)");
  });

  it.each([
    [401, 'auth'], [403, 'auth'], [429, 'quota'], [404, 'model'], [503, 'server']
  ])('HTTP %i → %s', async (status, kind) => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status }));
    await expect(generateExample({ ...options, fetchImpl })).rejects.toMatchObject({ kind });
  });

  it('400 API_KEY_INVALID → auth, 네트워크 오류 → network, 키 없음 → no-key', async () => {
    const invalid = vi.fn(async () => new Response(JSON.stringify({ error: { code: 400, message: 'API key not valid.', details: [{ reason: 'API_KEY_INVALID' }] } }), { status: 400 }));
    await expect(generateExample({ ...options, fetchImpl: invalid })).rejects.toMatchObject({ kind: 'auth' });
    const offline = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await expect(generateExample({ ...options, fetchImpl: offline })).rejects.toMatchObject({ kind: 'network' });
    await expect(generateExample({ ...options, apiKey: ' ' })).rejects.toMatchObject({ kind: 'no-key' });
  });
});

describe('예문 저장', () => {
  beforeEach(async () => {
    await Promise.all([db.words.clear(), db.examples.clear(), db.settings.clear()]);
    await setSetting('geminiApiKey', 'test-key');
  });

  it('두 번째 "예문 보기"는 API 호출 없이 저장된 예문을 쓴다', async () => {
    const added = await addWord('allocate', '할당하다', F);
    if (!added.ok) throw new Error();
    const fetchImpl = vi.fn(async () => okResponse('We allocate funds.'));
    expect(await ensureExample(added.word.id, fetchImpl)).toBe(true);
    expect(await ensureExample(added.word.id, fetchImpl)).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await db.examples.count()).toBe(1);
  });

  it('동시에 여러 번 눌러도 한 번만 호출하고, "하나 더"는 덮어쓰지 않고 추가한다', async () => {
    const added = await addWord('allocate', '할당하다', F);
    if (!added.ok) throw new Error();
    let n = 0;
    const fetchImpl = vi.fn(async () => okResponse(`Sentence ${++n} allocate.`));
    await Promise.all([ensureExample(added.word.id, fetchImpl), ensureExample(added.word.id, fetchImpl)]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await generateAndSaveExample(added.word.id, fetchImpl);
    const examples = await db.examples.orderBy('createdAt').toArray();
    expect(examples.map(example => example.sentence)).toEqual(['Sentence 1 allocate.', 'Sentence 2 allocate.']);
    const prompt = JSON.parse(String((fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1].body)).contents[0].parts[0].text;
    expect(prompt).toContain('Sentence 1 allocate.');
  });

  it('실패하면 아무것도 저장하지 않는다 (오류·중복 문장)', async () => {
    const added = await addWord('allocate', '할당하다', F);
    if (!added.ok) throw new Error();
    await expect(generateAndSaveExample(added.word.id, vi.fn(async () => new Response('{}', { status: 429 })))).rejects.toBeInstanceOf(GeminiError);
    expect(await db.examples.count()).toBe(0);
    const same = vi.fn(async () => okResponse('Same sentence.'));
    await generateAndSaveExample(added.word.id, same);
    await expect(generateAndSaveExample(added.word.id, same)).rejects.toMatchObject({ kind: 'duplicate' });
    expect(await db.examples.count()).toBe(1);
  });
});
