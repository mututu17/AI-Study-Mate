import { GeminiError, generateExample, normalizeSentence } from '@/lib/gemini';
import { uuid } from '@/lib/id';
import { db, type Example } from './db';
import { getSettings } from './settings';

export const getExamples = (wordId: string) => db.examples.where('wordId').equals(wordId).sortBy('createdAt');

export const deleteExample = (id: string) => db.examples.delete(id);

/** 같은 단어에 대한 생성 요청이 겹치면(중복 클릭·화면 두 곳) 한 번만 호출한다. */
const inFlight = new Map<string, Promise<Example>>();

/**
 * Gemini로 예문을 하나 만들어 기존 예문 아래에 추가 저장한다(덮어쓰지 않음).
 * 실패하면 아무것도 저장하지 않는다.
 */
export function generateAndSaveExample(wordId: string, fetchImpl?: typeof fetch): Promise<Example> {
  const running = inFlight.get(wordId);
  if (running) return running;
  const task = (async () => {
    const [word, settings, existing] = await Promise.all([db.words.get(wordId), getSettings(), getExamples(wordId)]);
    if (!word) throw new GeminiError('other', '단어가 삭제되어 예문을 만들 수 없어요.');
    const generated = await generateExample({
      apiKey: settings.geminiApiKey,
      model: settings.geminiModel,
      word: word.word,
      meaning: word.meaning,
      existing: existing.map(example => example.sentence),
      fetchImpl
    });
    const example: Example = { id: uuid(), wordId, ...generated, model: settings.geminiModel, createdAt: Date.now() };
    await db.transaction('rw', db.words, db.examples, async () => {
      if (!(await db.words.get(wordId))) throw new GeminiError('other', '단어가 삭제되어 예문을 저장하지 않았어요.');
      const sentences = new Set((await db.examples.where('wordId').equals(wordId).toArray()).map(item => normalizeSentence(item.sentence)));
      if (sentences.has(normalizeSentence(example.sentence))) throw new GeminiError('duplicate', '기존 예문과 같은 문장이 나왔어요. 다시 시도해 주세요.');
      await db.examples.add(example);
    });
    return example;
  })();
  inFlight.set(wordId, task);
  task.then(() => inFlight.delete(wordId), () => inFlight.delete(wordId));
  return task;
}

/**
 * "예문 보기": 저장된 예문이 있으면 그대로 쓰고(호출 없음), 없을 때만 Gemini로 만든다.
 * @returns Gemini를 호출했으면 true
 */
export async function ensureExample(wordId: string, fetchImpl?: typeof fetch): Promise<boolean> {
  if (inFlight.has(wordId)) { await inFlight.get(wordId); return true; }
  if (await db.examples.where('wordId').equals(wordId).count()) return false;
  await generateAndSaveExample(wordId, fetchImpl);
  return true;
}
