/**
 * 인트로 스플래시(IntroSplash)의 순수 로직. 화면과 분리해 단위 테스트할 수 있게 둔다.
 */

/**
 * 첫 접속 때 인트로를 자동으로 띄울지 여부. 기본은 끔이다: 본 화면(최신 회차 · 추천기)을 바로 보여 주고,
 * 인트로는 헤더의 로고나 [인트로 다시 보기] 버튼을 눌렀을 때만 재생한다.
 */
export const INTRO_AUTO_SHOW_ON_FIRST_VISIT = false;

/** 타이핑 문구. 줄바꿈은 두 줄 구성을 위해 \n 으로 둔다. */
export const HEADLINE = '감이 아닌 데이터로,\n나만의 로또를 설계하다.';
/** 타이핑 시작 시각(ms)과 글자 간격(ms) */
export const TYPE_START_MS = 900;
export const TYPE_INTERVAL_MS = 45;
/** 퇴장 전환 시간(ms) */
export const EXIT_MS = 300;

/** 공유 링크 파라미터(r 회차, g 게임)가 함께 있는지 */
export function hasShareParams(search: string): boolean {
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  return params.has('r') && params.has('g');
}

/**
 * 페이지를 열 때 인트로를 처음부터 띄울지 판별한다. 기본은 띄우지 않고, 공유 링크로 들어오면 공유 진단 화면을 바로 보여 준다.
 * 사용자가 헤더에서 직접 누른 재생은 이 판별과 무관하게 항상 동작한다.
 */
export function shouldShowIntro(input: { search: string }): boolean {
  return INTRO_AUTO_SHOW_ON_FIRST_VISIT && !hasShareParams(input.search);
}

/** 시간 경과에 따라 화면에 보여 줄 글자 수(줄바꿈 포함). 첫 글자는 TYPE_START_MS 에 나타난다. */
export function typedCount(elapsedMs: number, total: number = HEADLINE.length): number {
  if (elapsedMs < TYPE_START_MS) return 0;
  return Math.min(total, Math.floor((elapsedMs - TYPE_START_MS) / TYPE_INTERVAL_MS) + 1);
}

export interface BallPalette {
  base: string;
  shade: string;
  text: string;
}

/** 공식 로또 5색 구간: 1~10 노랑, 11~20 파랑, 21~30 빨강, 31~40 회색, 41~45 초록 */
const PALETTES = {
  yellow: { base: '#fbc400', shade: '#a77d00', text: '#0f172a' },
  blue: { base: '#69c8f2', shade: '#2b7fae', text: '#0f172a' },
  red: { base: '#ff7272', shade: '#b03a3a', text: '#ffffff' },
  gray: { base: '#aaadb0', shade: '#6b6f75', text: '#0f172a' },
  green: { base: '#b0d840', shade: '#6f9413', text: '#0f172a' },
} as const satisfies Record<string, BallPalette>;

export const PALETTE_CYCLE: BallPalette[] = [PALETTES.yellow, PALETTES.blue, PALETTES.red, PALETTES.gray, PALETTES.green];

/** 번호(1~45)에 맞는 공 색 */
export function ballPalette(n: number): BallPalette {
  if (n <= 10) return PALETTES.yellow;
  if (n <= 20) return PALETTES.blue;
  if (n <= 30) return PALETTES.red;
  if (n <= 40) return PALETTES.gray;
  return PALETTES.green;
}

/**
 * 공 배경 스타일. 공식 색을 단색 배경(backgroundColor)으로 먼저 깔고, 광택과 명암은 그 위 이미지로 덧씌운다.
 * 이미지 규칙이 적용되지 않는 환경에서도 공이 검게 비거나 번호가 안 보이는 일이 없도록 하기 위해서다.
 */
export function ballStyle(p: BallPalette): { backgroundColor: string; backgroundImage: string } {
  return {
    backgroundColor: p.base,
    backgroundImage: `radial-gradient(circle at 32% 28%, #ffffff 0%, rgba(255,255,255,0) 22%), radial-gradient(circle at 50% 50%, rgba(0,0,0,0) 55%, ${p.shade} 100%)`,
  };
}

/** 입체 광택: 왼쪽 위 하이라이트 + 원형 명암 */
export function ballGradient(p: BallPalette): string {
  return `radial-gradient(circle at 32% 28%, #ffffff 0%, rgba(255,255,255,0) 22%), radial-gradient(circle at 50% 50%, ${p.base} 55%, ${p.shade} 100%)`;
}

export interface ArcPoint {
  x: number;
  y: number;
}

/** 중앙이 위로 솟은 호(Arc) 위의 공 위치(px, 중심 기준). 좌우 대칭이다. */
export function arcPositions(count = 6, radiusX = 120, radiusY = 70, spreadDeg = 50): ArcPoint[] {
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const angle = ((-spreadDeg + 2 * spreadDeg * t) * Math.PI) / 180;
    return { x: Math.round(Math.sin(angle) * radiusX), y: Math.round(-Math.cos(angle) * radiusY) };
  });
}

/** 정규분포 곡선 경로 (viewBox 400 기준). 같은 입력이면 항상 같은 문자열이다. */
export function bellCurvePath(width = 400, baseY = 240, height = 170, mu = 200, sigma = 55): string {
  const parts: string[] = [];
  for (let x = 20; x <= width - 20; x += 4) {
    const y = baseY - Math.exp(-((x - mu) ** 2) / (2 * sigma * sigma)) * height;
    parts.push(`${parts.length === 0 ? 'M' : 'L'}${x} ${y.toFixed(1)}`);
  }
  return parts.join(' ');
}

/** 데이터 파형 경로. 가운데로 갈수록 진폭이 커진다. */
export function dataWavePath(width = 400, baseY = 215): string {
  const parts: string[] = [];
  for (let x = 20; x <= width - 20; x += 4) {
    const envelope = 0.35 + 0.65 * Math.exp(-((x - 200) ** 2) / (2 * 130 * 130));
    const y = baseY - 12 * Math.sin((x - 20) / 16) * envelope;
    parts.push(`${parts.length === 0 ? 'M' : 'L'}${x} ${y.toFixed(1)}`);
  }
  return parts.join(' ');
}
