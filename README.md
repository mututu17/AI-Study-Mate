# AI Study Mate

학습 자료를 바탕으로 퀴즈를 만들고, 풀이 결과와 오답을 브라우저에 저장하는 한국어 학습 웹 앱입니다.

## 화면 미리보기

실제 앱 화면을 캡처한 이미지입니다.

<p align="center">
  <img src="public/study-mate.png" alt="AI Study Mate 문제 생성 화면" width="100%" />
</p>

## 주요 기능

- 텍스트 입력 및 TXT 업로드, 문제 수(5/10/20), 유형(객관식/OX/혼합), 난이도 설정
- 서버에서 Gemini API를 한 번 호출해 문제·정답·해설을 JSON으로 생성
- 퀴즈 진행률, 즉시 채점, 해설, 결과 화면
- 학습 기록과 오답노트를 LocalStorage에 저장
- API 키가 없거나 Gemini 요청에 실패하면 원인을 표시하고 문제 생성을 중단

## 실행

Node.js 18.17 이상이 필요합니다.

```bash
npm install
Copy-Item .env.example .env.local
npm run dev
```

브라우저에서 `http://localhost:3000`을 엽니다. AI 문제 생성을 사용하려면 Google AI Studio에서 Gemini API 키를 발급받아 `.env.local`에 설정하세요.

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

키가 없으면 오류를 표시하고 문제 생성을 중단합니다. 무료 티어는 모델별 사용량 한도가 적용됩니다. 키는 서버 환경변수로만 읽으며 클라이언트에 전달하지 않습니다. TXT 자료는 최대 18,000자까지 AI 요청에 포함됩니다. 학습 기록과 오답은 현재 브라우저의 LocalStorage에 저장됩니다.

## 빌드

```bash
npm run build
npm start
```
