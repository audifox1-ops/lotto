# 🎱 로또 6/45 통계 분석 & 번호 추천 (2.0)

역대 당첨 데이터를 분석하고, 조건을 맞춘 번호 세트를 만들어 저장·공유하는 웹 앱입니다.
Next.js (App Router) + TypeScript + Tailwind CSS 로 작성되었고, Vercel 에 바로 배포할 수 있습니다.

> 로또 6/45는 매 회차 독립 추첨되는 무작위 시행입니다. 과거 통계가 당첨 확률을 높이지 않으며, 이 앱의 결과는 오락·참고용입니다.

## 주요 기능

| 탭 | 내용 |
| --- | --- |
| 추천 받기 | 예산(5,000~50,000원)에 맞춰 자동 분석 추천, 모드 A(빈도·미출현 선형 혼합) / B(콜드 넘버) / C(마르코프 전이) / D(자율), 고정수·제외수, 합계·홀짝·고저·AC·연번·게임 간 중복 필터, 희소 점수(Anti-Crowd) 표시, 영수증 분할 등록 |
| 통계 대시보드 | 기본 통계(출현 빈도, 미출현 주기, 홀짝·고저·합계·연번·끝수·AC 분포), 관계망 & 구조 심화(동반 출현 향상도, 이월·이웃수, 7×7 용지 히트맵), 무작위성 통계 검정(χ², 미출현 생존 확률, ACF, 런 검정), 당첨금 희석 & 자동·수동 분석(편중 지수, 내 조합 희석 진단) |
| 구매 복기 & 학습 | 구매 내역 입력(직접·QR 영수증·보관함 가져오기), 추첨 후 자동 채점, 회차별 복기와 낙첨 원인 태그, 누적 보정 프로필과 학습 강도 |
| 알고리즘 검증 | 전진 분석(walk-forward) 백테스팅 (최근 K회차, 미래 누수 없음), 무작위 기준선 비교, 엔트로피, 마르코프 무결성 검사 |
| 데이터 관리 | 동행복권 동기화, 회차 직접 입력(1등 배출 방식 선택 입력 포함), 파일 업로드(csv/tsv/txt/xlsx, CP949 자동 인식), 백업, 보관함 채점·가상 수익률 |

## 초보자 가이드 (3분 시작)

처음이라면 아래 세 단계만 따라 하세요. 앱 상단의 **[사용 가이드]** 버튼을 누르면 같은 내용을 더 자세히 볼 수 있습니다.

1. **예산 선택 & 자동 추천** — 추천 받기 탭에서 예산을 고르고 **[자동 분석 추천받기]** 를 누릅니다.
2. **구매 번호 간편 등록** — **[영수증 분할 등록]** 으로 저장하거나, 복권방 영수증의 QR 코드를 스캔합니다.
3. **추첨 후 자동 채점 & 학습** — 토요일 추첨 후 데이터 관리 탭에서 **[최신 회차 동기화]** 를 누르면 당첨 여부와 오차 원인이 자동 분석되어 다음 추천에 반영됩니다.

| 화면 | 언제 들어가나요 |
| --- | --- |
| 추천 받기 | 토요일 추첨 전 번호를 고를 때 |
| 통계 대시보드 | 번호를 고르기 전 과거 패턴을 참고할 때 |
| 구매 복기 & 학습 | 구매한 직후, 그리고 추첨 결과가 나온 뒤 |
| 알고리즘 검증 | 추천 방식이 과거에 실제로 나았는지 점검할 때 |
| 데이터 관리 | 토요일 추첨 후 최신 회차를 반영할 때 |

매뉴얼에는 **쉬운 용어 사전**(AC값, 희소 점수, 미출현 주기, 이월수·이웃수, 마르코프 전이 확률, 카이제곱 검정, Walk-Forward 백테스팅 등 검색 가능)과 **데이터 보관 & FAQ** 가 들어 있습니다. 데이터는 로그인 없이 이 브라우저에 저장되며, 브라우저 데이터를 지우면 기록이 사라지므로 백업을 권장합니다.

> 로또는 매 회차 독립 추첨입니다. 이 도구는 패턴을 시각화하고 선택 편향을 줄이는 참고 도구이며, 당첨 확률을 높이지 않습니다.

추천 결과는 메모/카카오톡 텍스트, 결과 카드 PNG, 로또 용지 형태의 OMR 가이드 PNG, 공유 링크(`?r=회차&m=모드&g=번호…`), xlsx/txt 로 내보낼 수 있습니다.

## 실행

```powershell
npm install
npm run dev        # http://localhost:3000
```

| 명령 | 설명 |
| --- | --- |
| `npm test` | Vitest 단위 테스트 (파서, 분석, 추천, 채점, 공유, 저장소, 백테스트) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | 프로덕션 빌드 |

## 저장소 모드

- **로컬 모드 (기본):** Supabase 환경 변수가 없으면 브라우저 `localStorage` 에 저장합니다. 기본 데이터셋은 `public/data/lotto_initial.tsv` 를 읽습니다. 화면 상단 배지에 현재 모드가 표시됩니다.
- **Supabase 모드:** `NEXT_PUBLIC_SUPABASE_URL` 과 `NEXT_PUBLIC_SUPABASE_ANON_KEY` 가 설정되면 `lotto_draws`, `saved_picks` 테이블을 사용합니다.

환경 변수는 `.env.example` 을 참고해 `.env.local` 에 넣으세요. `.env.local` 은 Git 에 올라가지 않습니다.

### Supabase 설정

1. Supabase 프로젝트를 만듭니다.
2. SQL Editor 에서 [`supabase/schema.sql`](supabase/schema.sql) 을 실행합니다.
3. 데이터 관리 탭의 “현재 데이터 전체를 Supabase에 업로드(시딩)” 버튼으로 기본 데이터를 올립니다.

> `schema.sql` 의 RLS 정책은 개인용(anon 전체 허용)입니다. 누구나 접속할 수 있는 공개 배포라면 정책을 Auth 기반으로 바꾸세요.

## 동행복권 동기화

`GET /api/lotto/sync?after=N` 은 서버에서 `https://www.dhlottery.co.kr/common.do?method=getLottoNumber&drwNo=…` 를 호출해 N 다음 회차부터 추첨된 회차를 가져옵니다.

- 회차마다 5초 시간 제한을 둡니다.
- 한 번에 최대 15회차를 가져오며, 더 있으면 클라이언트가 이어서 요청합니다.
- 실패하면 JSON 오류 메시지를 반환합니다 (브라우저에서 직접 호출하지 않습니다).

## Vercel 배포

1. GitHub 저장소를 Vercel 에 Import 합니다. 프레임워크는 **Next.js** 로 자동 감지됩니다.
2. 환경 변수(선택, Supabase 를 쓸 때만):

   | 이름 | 값 |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase 프로젝트 URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon(publishable) key |

3. Deploy 를 누르면 됩니다. 환경 변수를 나중에 넣었다면 Redeploy 가 필요합니다.

## 디렉터리 구조

```
app/                    App Router (layout, page, globals.css)
  api/lotto/sync/      동행복권 동기화 라우트 (서버 측 fetch)
components/             화면 컴포넌트 (AppShell, Dashboard, DeepPanels, Recommender, FeedbackLoop, Lab, DataManager, QrScannerModal, SharedBanner, QuickStartBanner, UserManual, DataProvider, ui)
lib/manual/content.ts   초보자 매뉴얼 문구, 용어 사전 검색, FAQ, 온보딩 키 (순수 모듈)
lib/lotto/              도메인 로직
  types.ts              타입
  constants.ts          상수, 공볼 색상
  parser.ts             CSV/TSV/xlsx 파싱, 열 별칭, 검증
  analytics.ts          통계 (빈도, 미출현, 분포, AC, 희석 지표, 신규 회차 변화)
  recommender.ts        추천 엔진 (모드 A/B/C, 필터 완화, max_iter 가드)
  validation.ts         전진 분석 백테스트, 무작위 기준선, 마르코프 무결성
  grading.ts            등수 판별, 가상 수익률
  share.ts              텍스트, 공유 링크, PNG 카드, OMR 시트
  export.ts             xlsx / txt / csv 내보내기
  rng.ts                시드 난수, Gumbel 노이즈
lib/storage.ts          Supabase / localStorage 저장소 어댑터
lib/sync.ts             동기화 클라이언트
public/data/            기본 데이터셋 (lotto_initial.tsv)
supabase/schema.sql     Supabase 테이블·RLS
tests/lotto.test.ts     Vitest 테스트
legacy_streamlit/       이전 Python(Streamlit) 버전 — 보관용, 실행 대상 아님
```

## 이전 버전

Python/Streamlit 버전은 `legacy_streamlit/` 에 그대로 보관했습니다 (삭제하지 않았습니다). 엔진과 테스트, 원본 CSV 도 함께 있습니다.
