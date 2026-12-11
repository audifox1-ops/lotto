/**
 * 초보자 매뉴얼·온보딩에 쓰는 문구와 검색 헬퍼. React 에 의존하지 않는 순수 모듈이다.
 * 화면 컴포넌트(QuickStartBanner, UserManual, InfoTooltip)가 이 데이터를 보여 준다.
 */

/** 첫 방문 퀵스타트 카드를 닫았는지 저장하는 localStorage 키 */
export const ONBOARDING_KEY = 'lotto_onboarding_dismissed';

/** AppShell 의 탭 키와 같아야 한다. */
export type ScreenKey = 'reco' | 'dash' | 'feedback' | 'lab' | 'data';

export interface QuickStartStep {
  step: 1 | 2 | 3;
  title: string;
  body: string;
  screen: ScreenKey;
}

export const QUICK_START_STEPS: QuickStartStep[] = [
  {
    step: 1,
    title: '예산 선택 & 자동 추천',
    body: '추천 받기 탭에서 5,000원~50,000원 예산을 고르고 [자동 분석 추천받기]를 누릅니다.',
    screen: 'reco',
  },
  {
    step: 2,
    title: '구매 번호 간편 등록',
    body: '추천된 번호를 [영수증 분할 등록]으로 바로 저장하거나, 복권방 종이 영수증의 QR 코드를 스캔합니다.',
    screen: 'feedback',
  },
  {
    step: 3,
    title: '추첨 후 자동 채점 & 학습',
    body: '토요일 추첨 후 데이터 관리에서 [최신 회차 동기화]를 누르면 당첨 여부와 오차 원인이 자동 분석되어 다음 추천에 반영됩니다.',
    screen: 'data',
  },
];

export interface ChapterStep {
  label: string;
  text: string;
}

/** 1장: 상황별 실전 순서 (①~④) */
export const REAL_WORLD_STEPS: ChapterStep[] = [
  { label: '①', text: '추천 받기 탭에서 예산을 고르고 번호를 받아 구매합니다.' },
  { label: '②', text: '구매 복기 & 학습 탭에서 QR 코드로 영수증을 등록하거나, 번호를 직접 입력합니다.' },
  { label: '③', text: '토요일 추첨 후 데이터 관리에서 최신 회차를 동기화하고, 구매 복기 탭에서 자동 채점과 다음 회차 학습 결과를 확인합니다.' },
  { label: '④', text: '번호는 카카오톡 복사, 메모 복사, OMR 가이드 PNG로 옮겨 적거나 마킹 용지에 옮길 때 활용합니다.' },
];

export interface ScreenGuide {
  key: ScreenKey;
  name: string;
  purpose: string;
  when: string;
}

/** 2장: 5대 핵심 화면 요약 (탭 순서 그대로) */
export const SCREEN_GUIDE: ScreenGuide[] = [
  {
    key: 'reco',
    name: '추천 받기',
    purpose: '예산에 맞는 번호 세트를 만들고, 구매 등록과 저장·공유를 합니다.',
    when: '토요일 추첨 전 번호를 고를 때 들어갑니다.',
  },
  {
    key: 'dash',
    name: '통계 대시보드',
    purpose: '과거 출현 빈도, 미출현 주기, 조합 패턴을 한눈에 봅니다. 기본 통계와 심화 분석 탭이 있습니다.',
    when: '번호를 고르기 전에 참고용으로 살펴볼 때 들어갑니다.',
  },
  {
    key: 'feedback',
    name: '구매 복기 & 학습',
    purpose: '산 번호를 등록하고, 추첨 후 자동 채점과 낙첨 원인 분석을 확인합니다.',
    when: '구매한 직후와 추첨 결과가 나온 뒤에 들어갑니다.',
  },
  {
    key: 'lab',
    name: '알고리즘 검증',
    purpose: '추천 방식이 과거에 무작위 번호보다 나았는지 백테스트로 확인합니다.',
    when: '추천 방식을 점검하고 싶을 때 들어갑니다.',
  },
  {
    key: 'data',
    name: '데이터 관리',
    purpose: '최신 회차 동기화, 회차 직접 입력, 파일 업로드, 백업을 합니다.',
    when: '토요일 추첨 후 한 번 들어가 최신 회차를 반영합니다.',
  },
];

export interface GlossaryEntry {
  term: string;
  /** 한 줄 요약. 정보 아이콘(툴팁)에도 쓴다. */
  short: string;
  /** 자세한 설명과 예시 */
  body: string;
  /** 검색에 추가로 쓸 별칭 */
  keywords: string[];
}

export const GLOSSARY: GlossaryEntry[] = [
  {
    term: 'AC값 (산술적 복잡도)',
    short: '번호 6개 사이 차이들이 얼마나 다양한지 나타내는 점수입니다. 값이 클수록 번호가 골고루 흩어져 있습니다.',
    body: '번호끼리 만들 수 있는 모든 차이 중 서로 다른 값의 개수에서 5를 뺀 값입니다. 번호가 비슷한 간격으로 늘어서 있으면 AC가 낮고, 흩어져 있으면 높습니다. 추천 받기 탭에서 최소 AC값을 정할 수 있습니다.',
    keywords: ['ac', '산술', '복잡도'],
  },
  {
    term: '희소 점수 (Anti-Crowd)',
    short: '다른 사람들과 번호가 겹칠 위험이 적은지 0~100점으로 나타냅니다. 70점 이상이면 희소 우수입니다.',
    body: '많은 사람이 고르는 패턴(생일 번호, 줄 맞춤, 연속 번호 등)일수록 감점합니다. 1등이 나와도 당첨금을 나눠 가질 가능성이 줄어든다는 뜻이며, 당첨 확률 자체를 높이지는 않습니다. 40점 미만은 희석 주의입니다.',
    keywords: ['anti-crowd', 'anticrowd', '희석', '희소', '점수'],
  },
  {
    term: '미출현 주기 (Cold Number)',
    short: '최근 몇 회차 동안 한 번도 나오지 않은 번호와 그 대기 기간입니다.',
    body: '마지막으로 나온 뒤 몇 회차가 지났는지 셉니다. 10회차 이상 나오지 않으면 장기 미출현으로 표시합니다. 다만 로또는 독립 추첨이라 오래 나오지 않았다고 곧 나온다는 뜻은 아닙니다.',
    keywords: ['cold', '콜드', '미출현', '장기 미출현', '대기'],
  },
  {
    term: '이월수 & 이웃수',
    short: '직전 회차 번호가 다시 나온 개수(이월수)와 그 바로 옆 번호(±1 이웃수)를 세는 지표입니다.',
    body: '예: 직전 회차에 13이 나왔고 이번에도 13이 나오면 이월수 1개입니다. 12나 14가 나오면 이웃수에 해당합니다. 무작위라면 이월수 평균은 약 0.8개입니다.',
    keywords: ['carryover', 'neighbor', '이웃', '이월'],
  },
  {
    term: '마르코프 전이 확률',
    short: '직전 회차 번호 뒤에 어떤 번호가 자주 이어졌는지 세어 만든 확률표입니다.',
    body: '회차 사이의 흐름을 표로 만듭니다. 추천 모드 C가 이 표를 씁니다. 로또는 독립 추첨이므로 전이 확률이 높다고 해서 다음 번호가 확실히 나오지는 않습니다. 알고리즘 검증 탭의 마르코프 무결성 항목으로 표가 올바른지 확인할 수 있습니다.',
    keywords: ['markov', '마르코프', '전이'],
  },
  {
    term: '카이제곱(χ²) 무작위성 검정',
    short: '특정 번호가 많이 또는 적게 나온 것이 우연인지 판별하는 통계 검정입니다.',
    body: '모든 번호가 똑같이 나온다고 가정했을 때와 실제 출현 횟수의 차이를 χ² 값으로 계산하고, 이를 p-value로 바꿉니다. p-value가 0.05보다 크면 정상 무작위 범위입니다. 45개 번호를 동시에 보면 우연히 낮은 p-value가 나올 수 있으니 참고로만 보세요.',
    keywords: ['chi', 'chi-square', 'χ2', 'χ²', '카이', '검정'],
  },
  {
    term: 'p-value (p값)',
    short: '우연으로 이만큼 치우칠 확률입니다. 0.05보다 작으면 우연으로 보기 어려운 편입니다.',
    body: 'p-value가 작을수록 관측된 치우침이 우연일 가능성이 낮습니다. 여러 검정을 한꺼번에 보면 우연히 작은 값이 나올 수 있으므로, 결과 한 개만으로 결론 내리지 마세요.',
    keywords: ['pvalue', 'p값', '유의', '확률'],
  },
  {
    term: 'Walk-Forward 백테스팅',
    short: '과거 시점으로 돌아가 그 당시 정보만으로 추천하고, 실제 결과와 비교하는 모의실험입니다.',
    body: '검증 대상 회차보다 앞선 회차만 써서 번호를 만들기 때문에 미래 데이터를 엿보지 않습니다. 같은 개수의 무작위 조합과 비교해 추천 방식이 실제로 나았는지 봅니다.',
    keywords: ['walk-forward', 'walkforward', '백테스트', '전진 분석', '검증'],
  },
  {
    term: '빈도 가중 비율 (alpha)',
    short: '자주 나온 번호를 얼마나 더 뽑을지 정하는 비율입니다. 1에 가까울수록 빈도 위주입니다.',
    body: '추천 모드 A에서 빈도 가중치와 미출현 가중치를 섞는 값입니다. 0에 가까우면 오래 나오지 않은 번호를 더 많이 뽑습니다.',
    keywords: ['alpha', '빈도', '가중', '모드 a'],
  },
  {
    term: 'Crowd Index (편중 지수)',
    short: '기대보다 몇 배나 많은 사람이 당첨됐는지 보여주는 지표입니다. 1보다 크면 기대보다 많이 당첨된 것입니다.',
    body: '실제 당첨자 수를 판매량에서 기대되는 당첨자 수로 나눈 값입니다. 1보다 크면 인기 번호 패턴이 많이 나왔다는 뜻이고, 당첨금이 나뉠 가능성이 높았다는 참고 지표입니다. 1등 당첨자가 0명인 이월 회차는 제외합니다.',
    keywords: ['crowd', '편중', '희석', '지수'],
  },
  {
    term: '학습 강도',
    short: '지난 복기 결과를 다음 추천에 얼마나 반영할지 정하는 비율입니다. 0%면 반영하지 않습니다.',
    body: '0%면 보정 없이 기준 전략만 씁니다. 과거 회차의 가중치는 한 회차가 지날 때마다 0.85배로 줄어들고, 최소 3회차가 쌓인 뒤에 보정 폭이 완전히 적용됩니다.',
    keywords: ['learning', '학습', '보정', '강도'],
  },
  {
    term: '영수증 분할 등록',
    short: '추천 게임을 실제 용지 1장(5게임) 단위로 나눠 구매 내역에 저장하는 것입니다.',
    body: '한 장에는 최대 5게임(A~E 슬롯)이 들어가며, 88회차부터 1게임은 1,000원입니다. 등록한 번호는 추첨 후 자동으로 채점됩니다.',
    keywords: ['영수증', '용지', '등록', '슬롯', 'a~e'],
  },
  {
    term: '보관함',
    short: '추천 결과를 저장해 두는 곳입니다. 추첨 후 자동 채점되고 가상 수익률이 계산됩니다.',
    body: '보관함 번호는 구매 복기 & 학습 탭에서 게임으로 가져와 구매 내역으로 등록할 수 있습니다.',
    keywords: ['pick', '저장', '보관'],
  },
];

/** 정보 아이콘(툴팁)에서 쓰는 용어 설명. 키는 GLOSSARY 의 term 과 같다. */
export const TERM_HELP: Record<string, string> = Object.fromEntries(GLOSSARY.map((g) => [g.term, g.short]));

/** 용어 사전 검색. 공백으로 나눈 모든 단어가 용어·별칭·설명 중 하나에 들어 있어야 맞는 것으로 본다. */
export function searchGlossary(query: string): GlossaryEntry[] {
  const words = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) return GLOSSARY;
  return GLOSSARY.filter((entry) => {
    const haystack = [entry.term, entry.short, entry.body, ...entry.keywords].join(' ').toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}

/** 툴팁용 용어 설명. 모르는 용어면 빈 문자열을 돌려준다. */
export function termHelp(term: string): string {
  const entry = GLOSSARY.find((g) => g.term === term);
  return entry ? entry.short : '';
}

export interface FaqItem {
  question: string;
  answer: string;
}

export const FAQ: FaqItem[] = [
  {
    question: '데이터는 어디에 저장되나요?',
    answer:
      '로그인 없이 이 브라우저의 저장소(localStorage)에 자동으로 저장됩니다. Supabase 가 설정된 환경이라면 서버에 저장됩니다. 로컬 모드에서는 구매·보관 기록이 이 브라우저 밖으로 나가지 않습니다.',
  },
  {
    question: '브라우저 캐시나 사이트 데이터를 지우면 어떻게 되나요?',
    answer:
      '저장된 기록이 함께 지워집니다. 주로 쓰는 기기 한 곳을 정해 사용하고, 데이터 관리 탭에서 보관함 JSON과 회차 데이터 xlsx 백업을 주기적으로 받아 두세요.',
  },
  {
    question: '과거 분석으로 당첨 확률을 높일 수 있나요?',
    answer:
      '아니요. 로또는 매 회차 독립 추첨이라 과거 패턴이 다음 당첨을 보장하지 않습니다. 이 도구는 많은 사람이 고르는 번호를 피하는 등 선택 편향을 줄이고, 번호를 합리적으로 즐기도록 돕는 참고 도구입니다.',
  },
  {
    question: '추첨 결과는 언제 반영되나요?',
    answer: '토요일 추첨 후 데이터 관리 탭에서 [최신 회차 동기화]를 누르면 반영되고, 구매 복기 탭에서 자동으로 채점됩니다.',
  },
  {
    question: 'QR 영수증은 어떻게 등록하나요?',
    answer:
      '구매 복기 & 학습 탭의 [QR코드 스캔 / 영수증 입력]을 누르고 카메라 스캔, 영수증 사진 업로드, QR 주소 붙여넣기 중 편한 방법을 고르세요.',
  },
];
