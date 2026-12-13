import { describe, expect, it } from 'vitest';
import {
  applyFontScale,
  earlyFontScaleScript,
  FONT_LARGE_CLASS,
  FONT_SCALE_KEY,
  isFontScale,
  nextFontScale,
  parseFontScale,
  readFontScale,
  writeFontScale,
  type FontScaleStorage,
} from '../fontScale';

/** 테스트용 가짜 저장소 — Map 을 localStorage 처럼 감싼다. */
function fakeStorage(initial: Record<string, string> = {}): FontScaleStorage & { dump: () => Record<string, string> } {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    dump: () => Object.fromEntries(map),
  };
}

/** 테스트용 가짜 html 요소 — classList 의 add/remove 만 흉내 낸다. */
function fakeRoot() {
  const classes = new Set<string>();
  return {
    classes,
    classList: {
      add: (token: string) => {
        classes.add(token);
      },
      remove: (token: string) => {
        classes.delete(token);
      },
    },
  };
}

describe('글자 크기 설정 값 해석', () => {
  it('저장 키와 클래스 이름은 globals.css · 기존 저장 키 규칙을 따른다', () => {
    expect(FONT_SCALE_KEY).toBe('lotto.v2.fontScale');
    expect(FONT_LARGE_CLASS).toBe('font-large');
  });

  it('large 만 large 로 읽고, 나머지는 모두 기본(normal)이다', () => {
    expect(parseFontScale('large')).toBe('large');
    expect(parseFontScale('normal')).toBe('normal');
    expect(parseFontScale('')).toBe('normal');
    expect(parseFontScale(null)).toBe('normal');
    expect(parseFontScale(undefined)).toBe('normal');
    expect(parseFontScale('LARGE')).toBe('normal');
    expect(parseFontScale('font-large')).toBe('normal');
  });

  it('타입 좁히기: normal · large 만 통과한다', () => {
    expect(isFontScale('normal')).toBe(true);
    expect(isFontScale('large')).toBe(true);
    expect(isFontScale('huge')).toBe(false);
    expect(isFontScale(null)).toBe(false);
    expect(isFontScale(2)).toBe(false);
  });

  it('토글은 두 모드를 오간다', () => {
    expect(nextFontScale('normal')).toBe('large');
    expect(nextFontScale('large')).toBe('normal');
    expect(nextFontScale(nextFontScale('normal'))).toBe('normal');
  });
});

describe('저장소 읽기 · 쓰기', () => {
  it('저장된 값이 없으면 기본(normal)이다', () => {
    expect(readFontScale(fakeStorage())).toBe('normal');
  });

  it('저장한 값을 그대로 다시 읽는다', () => {
    const storage = fakeStorage();
    writeFontScale('large', storage);
    expect(storage.dump()).toEqual({ [FONT_SCALE_KEY]: 'large' });
    expect(readFontScale(storage)).toBe('large');

    writeFontScale('normal', storage);
    expect(readFontScale(storage)).toBe('normal');
  });

  it('저장소가 없거나(getItem 이 던지는 경우 포함) 값이 깨져도 기본으로 돌아간다', () => {
    expect(readFontScale(null)).toBe('normal');
    const broken: FontScaleStorage = {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('storage blocked');
      },
    };
    expect(readFontScale(broken)).toBe('normal');
    expect(() => writeFontScale('large', broken)).not.toThrow();
    expect(() => writeFontScale('large', null)).not.toThrow();
  });

  it('다른 사이트가 넣은 알 수 없는 값은 무시한다', () => {
    expect(readFontScale(fakeStorage({ [FONT_SCALE_KEY]: 'gigantic' }))).toBe('normal');
  });
});

describe('html 클래스 반영', () => {
  it('large 는 font-large 를 붙이고, normal 은 떼어 낸다', () => {
    const root = fakeRoot();
    applyFontScale('large', root);
    expect([...root.classes]).toEqual([FONT_LARGE_CLASS]);

    applyFontScale('large', root);
    expect([...root.classes]).toEqual([FONT_LARGE_CLASS]);

    applyFontScale('normal', root);
    expect([...root.classes]).toEqual([]);
  });

  it('document 가 없는 서버(SSR)에서도 오류 없이 넘어간다', () => {
    expect(() => applyFontScale('large')).not.toThrow();
    expect(() => applyFontScale('large', null)).not.toThrow();
  });
});

describe('첫 페인트 전 인라인 스크립트', () => {
  /** 스크립트를 가짜 브라우저 환경에서 실제로 실행한다. */
  function run(script: string, saved: string | null, throwOnGet = false): Set<string> {
    const classes = new Set<string>();
    const document = {
      documentElement: {
        classList: {
          add: (token: string) => classes.add(token),
          remove: (token: string) => classes.delete(token),
        },
      },
    };
    const localStorage = {
      getItem: (key: string) => {
        if (throwOnGet) throw new Error('storage blocked');
        return key === FONT_SCALE_KEY ? saved : null;
      },
    };
    new Function('document', 'localStorage', script)(document, localStorage);
    return classes;
  }

  it('저장값이 large 이면 html 에 font-large 를 붙인다', () => {
    expect([...run(earlyFontScaleScript(), 'large')]).toEqual([FONT_LARGE_CLASS]);
  });

  it('저장값이 없거나 normal 이면 아무 클래스도 붙이지 않는다', () => {
    expect([...run(earlyFontScaleScript(), null)]).toEqual([]);
    expect([...run(earlyFontScaleScript(), 'normal')]).toEqual([]);
  });

  it('저장소가 막혀 있어도 예외를 밖으로 내보내지 않는다', () => {
    expect(() => run(earlyFontScaleScript(), null, true)).not.toThrow();
  });

  it('스크립트에는 저장 키와 클래스 이름이 그대로 들어 있다', () => {
    const script = earlyFontScaleScript();
    expect(script).toContain(FONT_SCALE_KEY);
    expect(script).toContain(FONT_LARGE_CLASS);
  });
});
