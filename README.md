# 🎱 로또 6/45 통계 분석 & 번호 추천 (2.0)

역대 당첨 데이터를 분석하고, 조건을 맞춘 번호 세트를 만들어 저장·공유하는 웹 앱입니다.
Next.js (App Router) + TypeScript + Tailwind CSS 로 작성되었고, Vercel 에 바로 배포할 수 있습니다.

> 로또 6/45는 매 회차 독립 추첨되는 무작위 시행입니다. 과거 통계가 당첨 확률을 높이지 않으며, 이 앱의 결과는 오락·참고용입니다.

## 주요 기능

| 탭 | 내용 |
| --- | --- |
| 추천 받기 | 예산(5,000~50,000원)에 맞춰 자동 분석 추천, 모드 A(빈도·미출현 선형 혼합) / B(콜드 넘버) / C(마르코프 전이) / D(자율), 고정수·제외수, 합계·홀짝·고저·AC·연번·게임 간 중복 필터, 희소 점수(Anti-Crowd) 표시, 영수증 분할 등록, **스마트 프리셋**(최근 3회 번호 제외 · 최다 출현 Top10 제외 · 직접 만든 프리셋 최대 5개 저장), **복권방 마킹 모드**(장별 마킹 체크, 화면 꺼짐 방지) |
| 통계 대시보드 | 기본 통계(출현 빈도, 미출현 주기, 홀짝·고저·합계·연번·끝수·AC 분포), 관계망 & 구조 심화(동반 출현 향상도, 이월·이웃수, 7×7 용지 히트맵), 무작위성 통계 검정(χ², 미출현 생존 확률, ACF, 런 검정), 당첨금 희석 & 자동·수동 분석(편중 지수, 내 조합 희석 진단) |
| 구매 복기 & 학습 | **주간 당첨 결과 카드**(회차별 구매액·당첨금·등수·회수율·베스트 게임, PNG 공유/저장, 텍스트 복사), **가계부**(월별 구매·당첨·순손익, 월 예산 가드, 모바일은 카드형), 구매 내역 입력(직접·QR 영수증·보관함 가져오기), 추첨 후 자동 채점, 회차별 복기와 낙첨 원인 태그, 누적 보정 프로필과 학습 강도 |
| 명당 지도 | 동행복권 공개 **1·2등 배출 판매점**을 Leaflet + OpenStreetMap 지도와 목록으로 표시. 기본은 **최근 10회 누적 명당**(여러 회차 배출을 판매점별로 합산, `1등 2회·2등 1회` 배지, 1등 배출 많은 순)이고 회차를 골라 한 회차만 볼 수도 있음(회차·등수·지역 필터, 1등 자동/수동/반자동 배지, 카카오맵·네이버지도 링크), **[내 주변 찾기(GPS)]** 로 현재 위치에서 가까운 순 정렬(하버사인 거리). 지난 배출 기록은 당첨 확률과 무관 |
| 알고리즘 검증 | 전진 분석(walk-forward) 백테스팅 (최근 K회차, 미래 누수 없음), 무작위 기준선 비교, 엔트로피, 마르코프 무결성 검사 |
| 데이터 관리 | 동행복권 동기화, 회차 직접 입력(1등 배출 방식 선택 입력 포함), 파일 업로드(csv/tsv/txt/xlsx, CP949 자동 인식), 백업, 보관함 채점·가상 수익률 |

홈 화면 상단에는 최신 추첨 회차에 구매 기록이 있으면 **자동 채점 배너**(당첨 게임 수·등수별 개수·총 당첨금, 복기 탭 이동)가 뜨고, 그 안에서 **토요일 추첨 알림**(브라우저 Notification API, 지원되지 않는 환경은 캘린더 .ics 안내)을 켤 수 있습니다.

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
| 명당 지도 | 근처의 1·2등 배출 판매점을 찾아볼 때 (지난 기록은 확률과 무관) |
| 알고리즘 검증 | 추천 방식이 과거에 실제로 나았는지 점검할 때 |
| 데이터 관리 | 토요일 추첨 후 최신 회차를 반영할 때 |

매뉴얼에는 **쉬운 용어 사전**(AC값, 희소 점수, 미출현 주기, 이월수·이웃수, 마르코프 전이 확률, 카이제곱 검정, Walk-Forward 백테스팅 등 검색 가능)과 **데이터 보관 & FAQ** 가 들어 있습니다. 데이터는 로그인 없이 이 브라우저에 저장되며, 브라우저 데이터를 지우면 기록이 사라지므로 백업을 권장합니다.

> 로또는 매 회차 독립 추첨입니다. 이 도구는 패턴을 시각화하고 선택 편향을 줄이는 참고 도구이며, 당첨 확률을 높이지 않습니다.

추천 결과는 메모/카카오톡 텍스트, 결과 카드 PNG, 로또 용지 형태의 OMR 가이드 PNG, 공유 링크(`?r=회차&m=모드&g=번호…`), xlsx/txt 로 내보낼 수 있습니다. 휴대폰에서는 카카오톡 공유를 OS 공유 시트로 열고, 이미지는 파일로 첨부할 수 있으면 그렇게 보냅니다.

## 모바일 화면과 홈 화면 설치

- **하단 메뉴**: 767px 이하 화면에서는 아래쪽 고정 메뉴(추천 · 통계 · 복기 · 명당 · 검증 · 데이터)로 화면을 바꿉니다. 넓은 화면에서는 위쪽 탭을 씁니다.
- **시트 화면**: 사용 가이드, QR 스캐너, 복권방 마킹 모드는 휴대폰에서 아래에서 올라오는 시트 또는 전체 화면으로 열립니다.
- **홈 화면 설치 (PWA)**: 앱 이름은 `로또분석랩`이며 주소창 없이 전체 화면으로 열립니다.
  - iPhone(Safari): 하단 **공유** 버튼 → **홈 화면에 추가** → **추가**
  - Android(Chrome): 오른쪽 위 메뉴(⋮) → **앱 설치** 또는 **홈 화면에 추가**
- **토요일 알림**: 사용 가이드 4장의 **[토요일 마감·추첨 캘린더 알림(.ics) 등록하기]** 로 `.ics` 파일을 받으면, 매주 토요일 19:30(판매 마감 30분 전)과 21:05(추첨 결과 확인) 반복 일정이 캘린더에 들어갑니다.

## 요금제 모드 (`NEXT_PUBLIC_APP_PLAN_MODE`)

| 값 | 동작 |
| --- | --- |
| 미설정 또는 `beta` (기본) | 모든 기능을 무료로 엽니다. 예산 최대 50,000원, 최대 10장. 상단에 "베타 테스트 기간 · Pro 분석 기능 전체 무료 개방 중"이 표시됩니다. |
| `live` | 무료 사용자는 예산 5,000원·1장 한도이고 확장 기능이 잠깁니다. 결제로 확인된 pro 등급만 전체 기능을 엽니다. |

요금제 정책은 `lib/plan.ts` 한 곳에 있습니다.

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

`GET /api/lotto/sync?after=N` 은 서버에서 동행복권 결과 JSON `https://www.dhlottery.co.kr/lt645/selectPstLt645Info.do?srchDir=center&srchLtEpsd=…` (공개 결과 페이지가 쓰는 주소, `lib/lotto/lt645.mjs`) 를 호출해 N 다음 회차부터 추첨된 회차를 가져옵니다. 당첨번호·보너스·추첨일·등수별 당첨금과 인원·총 판매액·1등 배출 방식(자동·수동·반자동)을 한 응답에서 읽습니다.

- 회차마다 5초 시간 제한을 둡니다.
- 한 번에 최대 15회차를 가져오며, 더 있으면 클라이언트가 이어서 요청합니다.
- 실패하면 JSON 오류 메시지를 반환합니다 (브라우저에서 직접 호출하지 않습니다).
- 배출 방식 값이 응답 규칙(winType0=0 이고 자동+수동+반자동 = 1등 인원)과 맞지 않으면 그 세 칸만 비워 두고 회차 동기화는 계속합니다.
- 동행복권의 해외 클라우드 IP 차단을 줄이려고 서울 리전(`icn1`)에서 실행하고, 성공 응답은 CDN 에 5분간 캐시합니다 (추첨 전 빈 응답과 실패 응답은 캐시하지 않습니다).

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
  api/lotto/stores/    1·2등 배출 판매점 조회 라우트 (서버 측 fetch, `?round=N` 한 회차 · `?mode=recent&latest=N&count=10` 최근 N회 누적)
app/manifest.ts         PWA 매니페스트 (홈 화면 설치)
components/             화면 컴포넌트 (AppShell, AutoGradeBanner, StoreMap, Dashboard, DeepPanels, Recommender, PresetBar, FeedbackLoop, WeeklyResultCard, LedgerCard, MarkingModeModal, Lab, DataManager, QrScannerModal, SharedBanner, LatestDrawHero, UserManual, DataProvider, ui)
lib/manual/content.ts   초보자 매뉴얼 문구, 용어 사전 검색, FAQ, 설치 안내, 온보딩 키 (순수 모듈)
lib/plan.ts             요금제 정책, 베타/라이브 모드, 기능 잠금
lib/lotto/              도메인 로직
  types.ts              타입
  constants.ts          상수, 공볼 색상
  parser.ts             CSV/TSV/xlsx 파싱, 열 별칭, 검증
  analytics.ts          통계 (빈도, 미출현, 분포, AC, 희석 지표, 신규 회차 변화)
  recommender.ts        추천 엔진 (모드 A/B/C, 필터 완화, max_iter 가드)
  validation.ts         전진 분석 백테스트, 무작위 기준선, 마르코프 무결성
  lt645.mjs             동행복권 결과 JSON 조회·파싱 (동기화 엔드포인트, 배출 방식 해석)
  grading.ts            등수 판별, 가상 수익률
  share.ts              텍스트, 공유 링크, PNG 카드(개별·주간 결과), 네이티브 공유, OMR 시트
  presets.ts            스마트 프리셋 (최근 3회·Top10 제외 계산, 사용자 프리셋 저장)
  weekly.ts             주간 당첨 결과 요약과 텍스트 형식
  ledger.ts             가계부 (회차 합계, 월별 요약, 월 예산 가드)
  calendar.ts           토요일 알림 .ics 생성과 다운로드
  export.ts             xlsx / txt / csv 내보내기
  rng.ts                시드 난수, Gumbel 노이즈
lib/storage.ts          Supabase / localStorage 저장소 어댑터
lib/sync.ts             동기화 클라이언트
public/data/            기본 데이터셋 (lotto_initial.tsv)
public/icons/           PWA 아이콘 (192, 512)
supabase/schema.sql     Supabase 테이블·RLS
tests/lotto.test.ts     Vitest 테스트 (추천·파서·통계)
tests/betaFeatures.test.ts  요금제, 가계부, 매니페스트 테스트
tests/freeFeatures.test.ts  스마트 프리셋, 주간 결과 카드, 캘린더, 매뉴얼 키워드 테스트
tests/manual.test.ts    용어 사전·FAQ·퀵스타트 테스트
```

## 이전 버전

2.0 이전의 Python/Streamlit 버전(`legacy_streamlit/`, 엔진·테스트·원본 CSV 포함)은 저장소에서 제거했습니다. 내용은 삭제 직전 커밋의 Git 기록에서 그대로 꺼낼 수 있습니다.

```bash
git log --oneline --diff-filter=D -- legacy_streamlit
git show <삭제 직전 커밋>:legacy_streamlit/README.md
```
