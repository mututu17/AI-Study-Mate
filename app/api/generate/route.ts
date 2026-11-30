import { NextResponse } from 'next/server';

type Question = { question: string; choices: string[]; answer: number; explanation: string; type: 'multiple' | 'ox' };

function validQuestions(value: unknown, count: number): value is Question[] {
  if (!Array.isArray(value) || value.length !== count) return false;
  return value.every(q => q && typeof q.question === 'string' && q.question.trim() &&
    Array.isArray(q.choices) && q.choices.length >= 2 && q.choices.every((choice: unknown) => typeof choice === 'string') &&
    Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length &&
    typeof q.explanation === 'string' && (q.type === 'multiple' || q.type === 'ox'));
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { material, count, type, difficulty } = body as { material?: string; count?: number; type?: string; difficulty?: string };
    if (typeof material !== 'string' || material.trim().length < 30) {
      return NextResponse.json({ error: '학습 자료를 30자 이상 입력해 주세요.' }, { status: 400 });
    }
    if (![5, 10, 20].includes(Number(count)) || !['multiple', 'ox', 'mixed'].includes(String(type)) || !['easy', 'normal', 'hard'].includes(String(difficulty))) {
      return NextResponse.json({ error: '문제 설정을 확인해 주세요.' }, { status: 400 });
    }
    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json({ error: 'Gemini API 키가 설정되지 않았습니다. .env.local에 GEMINI_API_KEY를 입력하고 서버를 다시 시작해 주세요.' }, { status: 503 });
    }

    const typeLabel = type === 'multiple' ? '객관식' : type === 'ox' ? 'OX' : '객관식과 OX 혼합';
    const difficultyLabel = difficulty === 'easy' ? '쉬움' : difficulty === 'hard' ? '어려움' : '보통';
    const prompt = `다음 학습 자료만 근거로 문제 ${count}개를 한국어로 만들어라. 문제 유형: ${typeLabel}. 난이도: ${difficultyLabel}. 객관식은 선택지 4개, 정답 인덱스는 0부터 시작한다. OX 문제는 choices를 ["O","X"]로 만들고 answer는 정답 인덱스다. 혼합형은 두 유형을 고르게 섞는다. 각 문제에 자료에 근거한 간결한 해설을 포함한다. JSON 형식으로만 응답한다.\n\n학습 자료:\n${material.trim().slice(0, 18000)}`;
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: '너는 교육용 퀴즈 생성기다. 항상 유효한 JSON 객체 하나만 반환한다. 형식: {"questions":[{"question":"문제","choices":["선택지"],"answer":0,"explanation":"해설","type":"multiple 또는 ox"}]}.' }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.7, thinkingConfig: { thinkingLevel: 'low' } }
      })
    });
    const data = await response.json();
    if (!response.ok) {
      const upstream = typeof data?.error?.message === 'string' ? data.error.message : '';
      if (response.status === 429) return NextResponse.json({ error: 'Gemini 무료 사용 한도에 도달했거나 요청이 많습니다. 잠시 후 다시 시도하거나 Google AI Studio 사용량을 확인해 주세요.' }, { status: 429 });
      if ([400, 401, 403].includes(response.status)) return NextResponse.json({ error: `Gemini API 키, 모델 또는 요청 설정을 확인해 주세요.${upstream ? ` (${upstream.slice(0, 240)})` : ''}` }, { status: response.status });
      if (response.status === 404) return NextResponse.json({ error: `설정한 Gemini 모델(${model})을 사용할 수 없습니다. GEMINI_MODEL을 확인해 주세요.` }, { status: 502 });
      console.error('Gemini API error:', response.status, upstream || 'unknown error');
      if (response.status >= 500) return NextResponse.json({ error: `Google Gemini 서버가 일시 오류(HTTP ${response.status})를 반환했습니다. 잠시 후 다시 시도해 주세요.${upstream ? ` (${upstream.slice(0, 180)})` : ''}` }, { status: 502 });
      return NextResponse.json({ error: `Gemini API 요청이 거부됐습니다 (HTTP ${response.status}).${upstream ? ` ${upstream.slice(0, 240)}` : ''}` }, { status: 502 });
    }
    const text = data?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || '').join('');
    if (!text) return NextResponse.json({ error: 'Gemini가 문제를 생성하지 못했습니다. 학습 자료를 확인한 뒤 다시 시도해 주세요.' }, { status: 502 });
    const parsed = JSON.parse(text);
    if (!validQuestions(parsed?.questions, Number(count))) throw new Error('invalid response schema');
    return NextResponse.json({ questions: parsed.questions });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return NextResponse.json({ error: 'Gemini 응답이 45초 안에 오지 않았습니다. 잠시 후 문제 수를 줄여 다시 시도해 주세요.' }, { status: 504 });
    }
    if (error instanceof SyntaxError || (error instanceof Error && error.message === 'invalid response schema')) {
      return NextResponse.json({ error: 'Gemini 응답을 읽지 못했습니다. 다시 생성해 주세요.' }, { status: 502 });
    }
    console.error('Quiz generation failed:', error);
    if (error instanceof TypeError) return NextResponse.json({ error: 'Google Gemini API에 연결하지 못했습니다. 인터넷 연결과 개발 서버 터미널의 네트워크 오류를 확인해 주세요.' }, { status: 502 });
    return NextResponse.json({ error: '요청 처리 중 서버 오류가 발생했습니다. 개발 서버 터미널 로그를 확인해 주세요.' }, { status: 500 });
  }
}
