# AI Study Mate — 영단어 학습

내가 등록한 영단어로 객관식 테스트를 반복하는 **브라우저 전용** 단어 학습 앱입니다.
서버·DB 없이 모든 데이터는 사용자 브라우저(IndexedDB)에 저장되고, 외부 호출은 Gemini API(예문 생성, 일괄 입력 정리) 하나뿐입니다.

**바로 사용하기: https://mututu17.github.io/AI-Study-Mate/**

## 주요 기능

- **단어 등록**: 단어 + 뜻 입력 후 Enter로 즉시 저장, 여러 줄 일괄 입력(구분자: 탭 → `-` → `:` → 쉼표, 첫 구분자만 사용), 중복 단어는 건너뛰고 알려 줌
- **단어장**: 검색, 정렬(최근 추가순·알파벳순·오답 많은 순), 출처 필터, 수정·삭제, 단어별 `학습 12회 · 오답 3회 · 정답률 75%` 표시, 오답률 50% 이상은 "취약" 배지
- **객관식 테스트**: 회차마다 Fisher–Yates 셔플, 한 회차 안 중복 출제 없음, 복습 예정 → 오답률 높은 → 학습 적은 단어 순으로 출제, 보기 = 정답 1개 + 오답 3~5개, 영어→뜻 / 뜻→영어 / 섞기, 키보드 `1~6` 선택 · `Enter` 다음, 틀린 단어만 다시 풀기
- **간격 반복 복습**: 정답이면 level +1 후 1일 → 2일 → 4일 → 7일(최대), 오답이면 level 0·내일 복습. 답 하나마다 바로 저장
- **AI 일괄 정리**: Gemini 키를 넣으면 형식을 지키지 않아도 됩니다. `revenue budget invoice`처럼 단어만 띄어쓰기로 나열하거나 `negotiate 협상하다`처럼 구분자 없이 적어도 Gemini가 단어와 한국어 뜻을 짝지어 저장합니다. 형식이 맞는 줄은 AI 없이 바로 저장합니다
- **Gemini 예문**: "예문 보기"는 저장된 예문이 있으면 그대로 보여주고, 없을 때만 Gemini를 호출해 영구 저장. "예문 하나 더"로 계속 누적
- **복습 알림**: 접속 시 배너와 안내 창(하루 한 번, "N일 만이에요"), 탭 제목 `(N) 단어 복습`, 선택 시 브라우저 알림(탭이 열려 있는 동안 약 45분 간격), 홈 화면 설치(PWA) 시 앱 아이콘 배지
- **백업**: CSV·PDF 내보내기, 내보낸 CSV·PDF로 단어·횟수·복습 일정·예문 복원(합치기 / 덮어쓰기)

### 준비 중 (UI만 있음)

- **기본 토익 단어 약 1,000개**와 **로그인·기기 간 동기화**는 DB·로그인 기능과 함께 추가할 예정입니다. 지금은 단어장의 "기본 토익" 필터, 설정의 "기본 토익 단어 사용" 토글, 로그인 버튼이 "준비 중"으로 표시되고 동작하지 않습니다.
- 데이터 구조(`source: "toeic" | "user"`, `settings.useToeicWords`, `settings.seedVersion`)와 출제 대상 필터는 미리 들어가 있습니다.

## 화면 미리보기

> 예시 데이터로 며칠간 사용한 상황을 재현해 찍은 화면입니다. 예문과 AI 일괄 정리 결과는 Gemini 응답 형식에 맞춘 예시입니다.
> 전체 화면은 [`docs/screenshots/`](docs/screenshots/)에 있습니다.

| 홈 | 단어장 |
| --- | --- |
| ![홈](docs/screenshots/02-home.png) | ![단어장](docs/screenshots/03-words.png) |

| 일괄 입력 AI 정리 (단어만 나열해도 뜻을 붙여 저장) |
| --- |
| ![일괄 입력 AI 정리](docs/screenshots/18-words-ai-bulk.png) |

| 테스트 (정답) | 테스트 (오답) | 결과 |
| --- | --- | --- |
| ![정답](docs/screenshots/07-test-correct.png) | ![오답](docs/screenshots/08-test-wrong.png) | ![결과](docs/screenshots/09-test-result.png) |

| 복습 알림 | 백업 | 설정 |
| --- | --- | --- |
| ![복습 알림](docs/screenshots/17-reminder-after-days.png) | ![백업](docs/screenshots/11-backup.png) | ![설정](docs/screenshots/13-settings.png) |

| 내보낸 PDF | 모바일 홈 | 모바일 테스트 |
| --- | --- | --- |
| ![PDF](docs/screenshots/14-pdf-export.png) | ![모바일 홈](docs/screenshots/15-mobile-home.png) | ![모바일 테스트](docs/screenshots/16-mobile-test.png) |

## 실행

Node.js 18.17 이상이 필요합니다.

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # 단위 테스트 (vitest)
npm run build      # 정적 파일을 out/ 에 생성
npm run preview    # out/ 미리보기
```

환경변수나 `.env` 파일은 필요 없습니다. 이전 버전에서 쓰던 `.env.local`의 `GEMINI_API_KEY`는 더 이상 읽지 않으니 지워도 됩니다.

## Gemini API 키

예문 생성과 일괄 입력 정리는 브라우저에서 Gemini API(`generativelanguage.googleapis.com`)를 직접 호출합니다.

1. [Google AI Studio](https://aistudio.google.com/apikey)에서 API 키를 발급합니다.
2. 앱의 **설정 → Gemini API**에 키를 입력합니다. 키는 그 브라우저의 IndexedDB에만 저장되며, 저장소 코드나 빌드 결과물에는 들어가지 않습니다.
3. 모델 기본값은 `gemini-3.5-flash-lite`이고 설정에서 바꿀 수 있습니다.

> **키 보호를 꼭 설정하세요.** 키가 브라우저에 저장되므로, Google Cloud 콘솔(API 및 서비스 → 사용자 인증 정보 → 해당 키)에서
> - **애플리케이션 제한사항 → HTTP 리퍼러**에 배포 주소(`https://mututu17.github.io/*`)와 개발 주소(`http://localhost:3000/*`)만 허용하고,
> - **API 제한사항**을 Generative Language API로 좁히고, AI Studio에서 **사용 한도(할당량·예산)**를 걸어 두세요.
>
> 공용 PC에서는 사용 후 설정에서 **키 삭제**를 누르세요.

### 일괄 입력 AI 정리

키가 있으면 일괄 입력 제목 옆에 "AI 정리" 표시가 붙고, 줄마다 이렇게 처리합니다.

| 입력 예 | 처리 |
| --- | --- |
| `allocate - 할당하다`, `merger: 합병` | 형식이 맞는 줄(영어 단어 + 한글 뜻): Gemini 없이 바로 저장 |
| `revenue budget invoice` | 단어만 나열: Gemini가 토익에서 자주 쓰는 뜻을 1~3개 붙여 단어마다 저장 |
| `negotiate 협상하다, carry out` | 구분자 없음·섞인 형식: 적힌 뜻은 그대로 쓰고, 없는 뜻만 채움. `carry out` 같은 숙어는 하나로 묶음 |
| `merger, acquisition`, `할당하다: allocate` | 뜻에 한글이 없거나 순서가 바뀐 줄도 Gemini에 맡김 |

- 형식이 맞지 않는 줄만 모아 1,500자 단위로 나눠 보냅니다. 진행 상황은 버튼에 "(1/3)"처럼 표시됩니다.
- Gemini가 입력에 없는 단어를 지어내거나 한글 뜻 없이 돌려준 항목은 저장하지 않습니다.
- 저장 후 "Gemini가 정리한 단어" 목록이 나옵니다. 뜻이 다르면 단어장에서 연필 아이콘으로 고치세요.
- Gemini 호출이 실패하면(키 오류, 사용 한도 등) 형식이 맞는 줄만 저장하고, 정리하지 못한 줄은 입력칸에 남겨 다시 시도할 수 있게 합니다.
- 키가 없으면 기존 구분자 규칙으로만 저장하고, 형식이 틀린 줄은 입력칸에 남깁니다.

## 데이터 저장과 백업

| 스토어 | 내용 |
| --- | --- |
| `words` | 단어·뜻·출처, 학습/오답/정답 횟수, 마지막 학습일, 다음 복습일, level(0~5) |
| `examples` | Gemini 예문 (단어당 여러 개 누적) |
| `sessions` | 테스트 회차 기록 (연속 학습일 계산) |
| `settings` | API 키, 모델명, 문제 수, 보기 수, 알림 등 |

- 첫 실행 때 `navigator.storage.persist()`로 영구 저장을 요청합니다.
- 스키마는 `storage/db.ts`의 `SCHEMA_STEPS`로 버전 관리합니다. 구조를 바꿀 때는 새 버전과 `upgrade` 마이그레이션 함수를 추가해 기존 데이터를 보존합니다.
- **브라우저 데이터를 지우면 학습 기록도 사라집니다.** 홈 화면의 "마지막 내보내기 N일 전"을 보고 주기적으로 백업하세요.

### 내보내기 형식

- **CSV** (`vocab-YYYY-MM-DD.csv`): UTF-8 BOM(엑셀 한글 깨짐 방지), RFC 4180. 예문은 `examples_json` 칸에 JSON 배열로 들어갑니다.

  ```csv
  schema_version,word,meaning,source,study_count,wrong_count,level,next_review_at,last_studied_at,created_at,examples_json
  1,allocate,"할당하다, 배분하다",user,12,3,2,2026-12-08,2026-12-04,2026-11-20,"[{""sentence"":""The budget was allocated to marketing."",""translation"":""예산이 마케팅에 배분되었다.""}]"
  ```

- **PDF** (`vocab-YYYY-MM-DD.pdf`): 단어/뜻/학습/오답/다음 복습일 표(예문 포함 선택). 같은 내용의 JSON을 PDF Info 사전의 `/VocabData` 키와 첨부파일 `vocab.json`에 함께 넣어 복원에 씁니다. 한글은 Noto Sans KR 서브셋을 내장합니다(글꼴 파일은 PDF를 처음 내보낼 때 한 번 내려받음).

### 불러오기

- `.csv`는 UTF-8로 읽고 깨지면 EUC-KR로 다시 읽습니다. `word,meaning` 두 열만 있는 단어 목록도 받습니다.
- `.pdf`는 `/VocabData` → 첨부 `vocab.json` 순으로 찾고, 둘 다 없으면 "이 앱에서 내보낸 PDF만 불러올 수 있어요"라고 안내합니다.
- 미리보기("새 단어 N개, 기존 단어 M개, 오류 K줄")를 보고 방식을 고릅니다.
  - **합치기**(기본): 같은 단어는 횟수·level은 큰 값, 복습일은 더 이른 날, 예문은 문장 기준 중복 제거 후 합침
  - **덮어쓰기**: 단어·예문·테스트 기록을 모두 지우고 파일 내용으로 교체(한 번 더 확인)
- 잘못된 행은 줄 번호와 이유를 보여 주고 건너뜁니다. 적용은 한 트랜잭션이라 중간에 실패하면 아무것도 바뀌지 않습니다.

## 알림의 한계

서버가 없으므로 알림은 사이트 탭이 열려 있을 때만 보낼 수 있습니다. 탭이 닫혀 있을 때의 푸시 알림은 지원하지 않습니다.
앱 아이콘 배지(`navigator.setAppBadge`)는 홈 화면에 설치한 경우 지원 브라우저에서만 표시되고, 지원하지 않으면 조용히 생략합니다.

## 배포 (GitHub Pages)

`.github/workflows/deploy.yml`이 `main`에 푸시될 때 테스트 → 정적 빌드 → GitHub Pages 배포를 수행합니다.

1. 저장소 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 바꿉니다.
2. `main`에 푸시하면 https://mututu17.github.io/AI-Study-Mate/ 에 배포됩니다. 저장소를 포크했다면 `https://<사용자>.github.io/<저장소이름>/`이 됩니다.
3. 진행 상황은 **Actions** 탭의 "Deploy to GitHub Pages"에서 확인합니다. 코드 변경 없이 다시 배포하려면 같은 화면의 **Run workflow**를 누릅니다.

다른 정적 호스팅에 올릴 때는 `npm run build` 후 `out/` 폴더를 올리면 됩니다. 하위 경로에 배포한다면 `NEXT_PUBLIC_BASE_PATH=/경로`로 빌드하세요.

## 폴더 구조

```
app/          Next.js 진입점 (정적 export, 브라우저에서만 렌더링)
components/   화면 (홈, 단어장, 테스트, 백업, 설정, 예문, 알림 모달)
storage/      IndexedDB 저장 계층 (Dexie): 스키마·마이그레이션, 단어, 일괄 입력, 예문, 회차, 설정
lib/          출제·셔플, 간격 반복, 일괄 입력 파서, Gemini 호출(예문·단어 정리), CSV, PDF, 백업 형식, 알림
public/       PWA manifest·서비스 워커·아이콘, PDF용 글꼴
tests/        vitest 단위 테스트
docs/         화면 캡처
```

## 라이선스 고지

- 원 저장소에는 별도 라이선스 파일이 없습니다.
- PDF용 글꼴 `public/fonts/NotoSansKR-Regular-subset.ttf`는 Noto Sans KR(© Adobe, Google)을 서브셋한 것으로 SIL Open Font License 1.1을 따릅니다. 전문은 `public/fonts/OFL-NotoSansKR.txt`에 있습니다.
- 사용 라이브러리: Next.js·React(MIT), Dexie.js(Apache-2.0), pdf-lib·@pdf-lib/fontkit(MIT), lucide-react(ISC).
- 기본 토익 단어 목록을 추가할 때는 시중 단어장을 복사하지 말고 직접 만들거나 자유 라이선스 자료로 구성합니다.
