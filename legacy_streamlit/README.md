# 로또 6/45 통계 분석 & 전략적 번호 추천기

역대 로또 6/45 당첨 데이터를 분석하고, 통계·확률 기반 번호 추천을 제공하는 웹 앱입니다.
계산은 Python(FastAPI), 화면은 정적 HTML/JS(Plotly.js)로 구성되어 **Vercel**에 배포합니다.

> **중요:** 로또 6/45는 매 회차 독립적으로 추첨되는 무작위 시행입니다. 과거 통계가 미래 당첨 확률을 높이지 않습니다. 이 앱의 추천은 오락·참고 목적이며 당첨을 보장하지 않습니다.

## 파일 구성

| 경로 | 설명 |
|---|---|
| `lotto_engine.py` | 계산 엔진: 데이터 로더, 통계, 필터, 추천 엔진, 내보내기 (화면 비의존) |
| `api/index.py` | FastAPI 엔드포인트 (`/api/load`, `/api/stats`, `/api/recommend`, `/api/export`) |
| `public/index.html`, `public/style.css`, `public/app.js` | 화면 (대시보드 / 추천기 / 안내) |
| `cashlogy-lotto-all.csv` | 기본 데이터 (1~1,253회차, 탭 구분 CP949) |
| `vercel.json` | Vercel 함수 설정 (`includeFiles`로 CSV를 함수 번들에 포함) |
| `.vercelignore` | 배포 번들에서 제외할 파일 (tests, legacy 등) |
| `requirements.txt` | 실행 의존성 (Vercel이 이 파일을 읽어 설치) |
| `requirements-dev.txt` | 테스트 의존성 (`requirements.txt` + pytest, httpx) |
| `tests/test_engine.py` | 계산 엔진 테스트 (36개) |
| `tests/test_api.py` | API 엔드포인트 테스트 (18개) |
| `legacy/streamlit_app.py` | 이전 Streamlit 버전 (참고용, 배포에 사용하지 않음) |

## 시스템 구조

```
브라우저 (public/)                          서버 (api/index.py → lotto_engine.py)
─────────────────                          ─────────────────────────────────────
데이터 패널  ── POST /api/load ─────────▶  LottoDataLoader: 파싱·컬럼 매핑·검증·정렬
대시보드     ── POST /api/stats ───────▶  LottoStatistics: 빈도·미출현·패턴·합계 분포
추천기       ── POST /api/recommend ───▶  RecommendationEngine: 모드 A·B·C + 필터 + 완화
내보내기     ── POST /api/export ──────▶  xlsx / txt 생성
```

- 서버는 요청마다 데이터를 받아 계산하며, 업로드한 파일을 디스크에 저장하지 않습니다.
- 같은 데이터 입력은 함수 캐시(`lru_cache`)로 재파싱을 피합니다.
- 화면의 모든 요청은 상대 경로(`/api/...`)를 사용하므로 로컬과 Vercel에서 동일하게 동작합니다.

### 입력 데이터 스키마

- 필수 컬럼: `회차`, `n1`~`n6`, `bonus`
- 선택 컬럼: `drwNoDate`(추첨일), 1~5등 당첨금·당첨자수, `totSellamnt`
- 자동 인식 별칭 예: `drwNo`, `Round`, `No1`~`No6`, `번호1`~`번호6`, `보너스`, `추첨일`
- 인식되지 않으면 데이터 패널의 "컬럼 매핑" 폼에서 직접 지정합니다.
- 구분자(탭·쉼표·세미콜론·파이프)와 인코딩(UTF-8·CP949·EUC-KR)은 자동 감지합니다.
- 과학적 표기법(`1.15132E+11`), 천 단위 콤마, 빈 값은 수치로 안전하게 변환합니다.
- 검증 탈락 사유: 결측/비수치, 정수 아님, 1~45 범위 초과, 본번호 중복, 보너스와 본번호 중복, 회차 중복.
- 데이터는 회차 기준 오름차순으로 정렬합니다 (내림차순 파일도 지원).

### 통계 지표

- **출현 빈도**: 보너스 포함/미포함 토글, Top/Bottom N
- **미출현 주기**: 번호별 마지막 출현 이후 회차 수, 최근 N회차 미출현 번호
- **홀짝·고저 분포**: 회차별 홀수 개수, 저번호(1~22) 개수
- **합계 분포**: 평균 μ, 표준편차 σ, μ±σ 구간, 10~90분위
- **연번 쌍 분포**: 0쌍 / 1쌍 / 2쌍 이상
- **끝수 분포**: `num % 10`의 0~9 빈도, 같은 끝수가 2개 이상 포함된 회차 비율
- **AC값**: 6개 번호의 모든 쌍 차이 중 고유값 개수를 `U`라 할 때 `AC = U − 5`

## 추천 알고리즘

모든 추천 결과는 중복 없는 1~45 정수 6개를 오름차순으로 반환합니다.

| 모드 | 가중치 | 설명 |
|---|---|---|
| **A. 통계 가중치 밸런스** | `α · 출현빈도비율 + (1−α) · 미출현비율` | α(빈도 가중 비율)를 0~1로 조절 |
| **B. 역발상(Cold)** | `sqrt(gap+1)` 또는 `exp(gap/τ)` | 오래 나오지 않은 번호에 비선형 가중 |
| **C. 마르코프 전이** | 직전 회차 번호 → 다음 회차 출현 확률 | 45×45 전이 행렬, 라플라스 스무딩. 선택적으로 직전 회차와 유사한 과거 전이에 가중 (Jaccard) |

- 샘플링: 가중치의 로그에 Gumbel 노이즈를 더해 상위 k개를 고르는 방식으로, 비복원 가중 추출과 같은 분포를 따릅니다.
- 기본 필터: 합계 μ±σ 구간, 홀수·저번호 개수 1~5개, AC ≥ 7, 연번 2쌍 이하. 모두 화면에서 조절할 수 있습니다.
- 추천 시 `seed`를 지정하면 같은 결과를 재현할 수 있습니다 (API 전용, 화면은 매번 무작위).

### 제약 조건

- 고정수: 최대 5개, 제외수: 최대 38개(39개 미만)
- 고정수와 제외수가 겹치거나 범위·개수를 벗어나면 생성 전에 오류를 표시하고, 서버도 같은 규칙으로 검사합니다.

### 무한 루프 방지

- 한 게임당 최대 `max_iter`회(기본 10,000) 시도합니다.
- 조건을 만족하지 못하면 필터를 단계적으로 완화합니다: 전체 필터 → AC·연번 제외 → 합계 제외 → 필터 없음(유효성만 검사).
- 완화된 게임에는 완화 단계를 표시하며, 전 단계 실패 시에도 가장 적은 위반의 근사 조합을 반환합니다.
- 생성 게임끼리는 중복되지 않도록 합니다.

## API

| 메서드·경로 | 본문 | 응답 |
|---|---|---|
| `POST /api/load` | `{source}` | 정제 리포트, 회차 범위, 기본 필터(합계 μ±σ), 미리보기 20행 |
| `POST /api/stats` | `{source, round_from, round_to, include_bonus, recent_n, top_n}` | 빈도·미출현·패턴·합계 분포 등 전체 통계 |
| `POST /api/recommend` | `{source, mode, n_games, params, fixed, excluded, filters, max_iter, seed}` | 게임 목록(번호, 지표, 완화 단계, 경고) |
| `POST /api/export` | `{format: "xlsx"｜"txt", games[]}` | 파일 다운로드 |

`source`는 `{"kind": "default"}`(저장소 CSV), `{"kind": "demo", "demo_seed": n}`, `{"kind": "upload", "filename", "data_b64", "mapping"}` 중 하나입니다.
입력 오류는 HTTP 422, 컬럼 매핑 실패는 `detail.error == "column_mapping"`으로 응답합니다.

## 로컬 실행

Windows PowerShell 기준입니다.

```powershell
cd "C:\Users\SAMSUNG\Claude Code\Lotto"
python -m pip install -r requirements-dev.txt
python -m uvicorn api.index:app --port 8000
```

브라우저에서 http://localhost:8000 을 엽니다.

테스트 실행:

```powershell
python -m pytest tests -v
```

## Vercel 배포

1. 이 폴더를 GitHub 저장소로 올립니다 (`cashlogy-lotto-all.csv` 포함).
2. Vercel 대시보드에서 **Add New → Project**를 선택하고 해당 저장소를 Import합니다.
3. Framework Preset은 **Other**로 두고, Build Command와 Output Directory는 비워 둡니다.
   Vercel이 `api/index.py`의 FastAPI `app`을 자동으로 찾고, `public/`을 정적 파일로 제공합니다.
4. Deploy를 누릅니다. 이후 GitHub `main` 브랜치에 push할 때마다 자동으로 재배포됩니다.

배포 후 확인: `https://<프로젝트>.vercel.app/api/load` 는 POST 전용이므로, 화면이 열리고 "로드 완료"가 표시되면 정상입니다.

### Vercel 제약

- **요청 본문 4.5MB 한도**: 업로드 파일은 3MB 이하로 제한합니다 (base64 부풀림 고려).
- **서버리스 실행 시간**: 추천 생성은 보통 수십 밀리초 안에 끝나지만, `max_iter`를 크게 올리면 시간이 늘어납니다.
- **파일 저장 없음**: 업로드한 데이터는 요청 처리 후 버려지며, 사용자마다 다시 올려야 합니다.
- 함수 번들에 CSV가 포함되도록 `vercel.json`의 `includeFiles`를 지정했습니다. 저장소에서 CSV를 지우면 "기본 데이터" 소스가 동작하지 않습니다.

## 통계적 한계와 유의사항

1. **독립시행**: 각 회차의 추첨은 이전 결과와 독립입니다. 미출현 번호가 "곧 나올 차례"라는 근거는 없습니다 (도박사의 오류).
2. **표본 크기**: 회차 수가 적으면 빈도와 전이 확률의 신뢰도가 낮습니다. 스무딩과 μ±σ 구간은 이런 불확실성을 완화하기 위한 장치일 뿐입니다.
3. **다중 비교**: 여러 지표를 보고 번호를 고르면 우연한 패턴을 과신하기 쉽습니다.
4. **기본 필터는 규칙일 뿐**: 역대 분포에서 흔한 조합 특성을 고른 것이며, 이를 만족한다고 당첨 확률이 높아지지 않습니다.
5. **당첨금 정보**: 1등 당첨금·당첨자 수는 회차별로 크게 다르며, 이 앱은 기대값·수익을 계산하지 않습니다.
6. **가상 데이터**: 데모 데이터는 기능 점검용이며 실제 당첨 번호가 아닙니다.
