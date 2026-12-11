/**
 * 인트로 스플래시(IntroSplash)의 순수 로직. 화면과 분리해 단위 테스트할 수 있게 둔다.
 * 저장소는 인자로 받아서 테스트에서는 가짜 저장소를 넣고, 브라우저에서는 localStorage 를 넣는다.
 */

/** 다음 접속부터 인트로를 건너뛰는 설정 키 */
export const INTRO_SKIP_KEY = 'lotto_intro_skip';
/** 이전 버전 소개 화면의 설정 키. 이미 "다음부터 바로 열기"를 고른 방문자를 존중하려고 함께 읽는다. */
export const LEGACY_WELCOME_KEY = 'lotto_welcome_dismissed';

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

/** 자동 노출 여부. 건너뛰기 설정이 있거나 공유 링크로 들어왔으면 인트로를 띄우지 않는다. */
export function shouldShowIntro(input: { skipped: boolean; search: string }): boolean {
  if (input.skipped) return false;
  return !hasShareParams(input.search);
}

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem' | 'removeItem'>;

/** 건너뛰기 설정을 읽는다. 저장소가 없거나 접근이 막히면 false(인트로를 보여 준다). */
export function readIntroSkip(storage: ReadStorage | null): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(INTRO_SKIP_KEY) === '1' || storage.getItem(LEGACY_WELCOME_KEY) === '1';
  } catch {
    return false;
  }
}

/** 건너뛰기 설정을 쓴다. 새 키를 기록하고 이전 키는 지운다. 저장이 막혀도 앱은 계속 동작한다. */
export function writeIntroSkip(storage: WriteStorage | null, skip: boolean): void {
  if (!storage) return;
  try {
    if (skip) storage.setItem(INTRO_SKIP_KEY, '1');
    else storage.removeItem(INTRO_SKIP_KEY);
    storage.removeItem(LEGACY_WELCOME_KEY);
  } catch {
    // 저장이 막힌 환경이면 다음 접속에 인트로가 다시 나올 뿐이다.
  }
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
