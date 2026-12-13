/**
 * 큰 글씨 모드 — 순수 로직과 저장소·문서 접근을 한 곳에 모은다.
 *
 * 앱 전체의 글자 크기는 html 의 font-size 하나로 정한다(globals.css). Tailwind 의 글자·여백·버튼·로또 공
 * 크기가 모두 rem 단위라서, 루트 글자 크기를 키우면 화면이 같은 비율로 통째로 커진다.
 * 설정은 localStorage 에 두고, 첫 화면이 그려지기 전에 적용해야 기본 크기가 잠깐 보이는 깜빡임이 없다.
 * 그래서 layout.tsx 가 아래 earlyFontScaleScript() 를 <head> 에 인라인으로 넣는다.
 */

export type FontScale = 'normal' | 'large';

/** 저장 키. 앱의 다른 설정과 같이 lotto.v2 접두사를 쓴다. */
export const FONT_SCALE_KEY = 'lotto.v2.fontScale';
/** html 에 붙는 클래스 이름 (globals.css 의 html.font-large 와 같아야 한다). */
export const FONT_LARGE_CLASS = 'font-large';

/** localStorage 처럼 동작하는 최소 인터페이스 (테스트에서 가짜 저장소를 넣을 수 있게). */
export interface FontScaleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** document.documentElement 처럼 classList 만 쓰는 최소 인터페이스 (테스트용). */
export interface FontScaleRoot {
  classList: { add(token: string): void; remove(token: string): void };
}

export function isFontScale(value: unknown): value is FontScale {
  return value === 'normal' || value === 'large';
}

/** 저장소에서 읽은 문자열을 안전하게 해석한다. 모르는 값·빈 값은 기본(normal)이다. */
export function parseFontScale(raw: string | null | undefined): FontScale {
  return raw === 'large' ? 'large' : 'normal';
}

/** 토글: 반대 모드. */
export function nextFontScale(scale: FontScale): FontScale {
  return scale === 'large' ? 'normal' : 'large';
}

/** 브라우저 저장소. 접근 자체가 막힌 환경(사생활 보호 모드 등)에서는 null 이다. */
function browserStorage(): FontScaleStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** 저장된 큰 글씨 설정. 저장소를 쓸 수 없거나 값이 깨졌으면 'normal'. */
export function readFontScale(storage: FontScaleStorage | null = browserStorage()): FontScale {
  try {
    return parseFontScale(storage?.getItem(FONT_SCALE_KEY));
  } catch {
    return 'normal';
  }
}

/** 설정을 저장한다. 저장에 실패해도 이번 화면은 그대로 쓸 수 있도록 오류를 던지지 않는다. */
export function writeFontScale(scale: FontScale, storage: FontScaleStorage | null = browserStorage()): void {
  try {
    storage?.setItem(FONT_SCALE_KEY, scale);
  } catch {
    // 저장소가 가득 찼거나 막힌 경우 — 이번 방문에는 화면만 바뀐다.
  }
}

/** html 에 큰 글씨 클래스를 반영한다. 서버(SSR)에는 document 가 없으므로 조용히 넘어간다. */
export function applyFontScale(scale: FontScale, root?: FontScaleRoot | null): void {
  const el = root === undefined ? (typeof document === 'undefined' ? null : document.documentElement) : root;
  if (!el) return;
  if (scale === 'large') el.classList.add(FONT_LARGE_CLASS);
  else el.classList.remove(FONT_LARGE_CLASS);
}

/**
 * 첫 페인트 전에 저장값을 적용하는 인라인 스크립트 (layout.tsx 의 <head>).
 * React 가 화면을 그리기 전에 실행되므로, 큰 글씨를 켜 둔 사용자는 작은 글씨가 잠깐 보이는 깜빡임을 겪지 않는다.
 * 저장소 접근이 막힌 브라우저에서도 페이지가 멈추지 않도록 try/catch 로 감싼다.
 */
export function earlyFontScaleScript(): string {
  return `(function(){try{if(localStorage.getItem(${JSON.stringify(FONT_SCALE_KEY)})==='large'){document.documentElement.classList.add(${JSON.stringify(FONT_LARGE_CLASS)});}}catch(e){}})();`;
}
