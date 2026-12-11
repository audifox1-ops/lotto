import { describe, expect, it } from 'vitest';
import {
  arcPositions,
  ballGradient,
  ballPalette,
  bellCurvePath,
  dataWavePath,
  EXIT_MS,
  hasShareParams,
  HEADLINE,
  INTRO_SKIP_KEY,
  LEGACY_WELCOME_KEY,
  PALETTE_CYCLE,
  readIntroSkip,
  shouldShowIntro,
  TYPE_INTERVAL_MS,
  TYPE_START_MS,
  typedCount,
  writeIntroSkip,
} from '../lib/lotto/intro';

/** 테스트용 저장소: Storage 의 getItem/setItem/removeItem 만 흉내 낸다 */
function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('공유 링크 감지', () => {
  it('r 과 g 가 함께 있으면 공유 링크다', () => {
    expect(hasShareParams('?r=1254&m=A&g=4-12-19-27-35-42')).toBe(true);
    expect(hasShareParams('r=1254&g=4-12-19-27-35-42')).toBe(true);
  });

  it('한쪽만 있거나 아무것도 없으면 공유 링크가 아니다', () => {
    expect(hasShareParams('?r=1254')).toBe(false);
    expect(hasShareParams('?g=4-12-19-27-35-42')).toBe(false);
    expect(hasShareParams('')).toBe(false);
  });
});

describe('인트로 자동 노출 판별', () => {
  it('처음 접속(건너뛰기 설정 없음, 공유 링크 없음)에는 보여 준다', () => {
    expect(shouldShowIntro({ skipped: false, search: '' })).toBe(true);
  });

  it('건너뛰기 설정이 있는 재방문자에게는 자동으로 우회한다', () => {
    expect(shouldShowIntro({ skipped: true, search: '' })).toBe(false);
  });

  it('공유 링크로 들어오면 인트로를 띄우지 않고 공유 진단으로 바로 간다', () => {
    expect(shouldShowIntro({ skipped: false, search: '?r=1254&g=4-12-19-27-35-42' })).toBe(false);
  });
});

describe('건너뛰기 설정 저장 · 읽기 (lotto_intro_skip)', () => {
  it('키 이름은 고정 값이다', () => {
    expect(INTRO_SKIP_KEY).toBe('lotto_intro_skip');
  });

  it('체크 후 입장하면 저장되고, 다음 접속에는 자동으로 우회한다', () => {
    const store = fakeStorage();
    writeIntroSkip(store, true);
    expect(store.map.get(INTRO_SKIP_KEY)).toBe('1');
    const skipped = readIntroSkip(store);
    expect(skipped).toBe(true);
    expect(shouldShowIntro({ skipped, search: '' })).toBe(false);
  });

  it('체크를 해제하고 입장하면 설정이 지워져 다음 접속에 다시 보인다', () => {
    const store = fakeStorage({ [INTRO_SKIP_KEY]: '1' });
    writeIntroSkip(store, false);
    expect(store.map.has(INTRO_SKIP_KEY)).toBe(false);
    expect(shouldShowIntro({ skipped: readIntroSkip(store), search: '' })).toBe(true);
  });

  it('이전 버전 키(lotto_welcome_dismissed)가 남아 있으면 건너뛰기로 읽는다', () => {
    expect(readIntroSkip(fakeStorage({ [LEGACY_WELCOME_KEY]: '1' }))).toBe(true);
  });

  it('새 설정을 쓸 때 이전 버전 키는 함께 지운다', () => {
    const store = fakeStorage({ [LEGACY_WELCOME_KEY]: '1' });
    writeIntroSkip(store, true);
    expect(store.map.has(LEGACY_WELCOME_KEY)).toBe(false);
    expect(store.map.get(INTRO_SKIP_KEY)).toBe('1');
  });

  it('저장소가 없거나 접근이 막히면 건너뛰지 않는다(인트로를 보여 준다)', () => {
    expect(readIntroSkip(null)).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
    };
    expect(readIntroSkip(broken)).toBe(false);
    const writeBroken = {
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('quota');
      },
    };
    expect(() => writeIntroSkip(writeBroken, true)).not.toThrow();
    expect(() => writeIntroSkip(null, true)).not.toThrow();
  });
});

describe('타이핑 · 퇴장 타이밍', () => {
  it('첫 글자는 900ms 뒤에 나타나고, 글자마다 45ms 간격이다', () => {
    expect(TYPE_START_MS).toBe(900);
    expect(TYPE_INTERVAL_MS).toBe(45);
    expect(typedCount(0)).toBe(0);
    expect(typedCount(TYPE_START_MS - 1)).toBe(0);
    expect(typedCount(TYPE_START_MS)).toBe(1);
    expect(typedCount(TYPE_START_MS + TYPE_INTERVAL_MS)).toBe(2);
  });

  it('마지막 글자가 나온 뒤에는 전체 문구에서 멈춘다', () => {
    const total = HEADLINE.length;
    expect(typedCount(TYPE_START_MS + (total - 1) * TYPE_INTERVAL_MS, total)).toBe(total);
    expect(typedCount(10_000_000, total)).toBe(total);
  });

  it('문구는 두 줄이고, 퇴장 전환은 300ms 이다', () => {
    expect(HEADLINE.split('\n')).toHaveLength(2);
    expect(HEADLINE.split('\n')[0]).toBe('감이 아닌 데이터로,');
    expect(EXIT_MS).toBe(300);
  });
});

describe('공 색상 · 배치', () => {
  it('공식 로또 5색 구간을 따른다 (1~10 노랑, 11~20 파랑, 21~30 빨강, 31~40 회색, 41~45 초록)', () => {
    expect(ballPalette(1)).toBe(PALETTE_CYCLE[0]);
    expect(ballPalette(10)).toBe(PALETTE_CYCLE[0]);
    expect(ballPalette(11)).toBe(PALETTE_CYCLE[1]);
    expect(ballPalette(20)).toBe(PALETTE_CYCLE[1]);
    expect(ballPalette(21)).toBe(PALETTE_CYCLE[2]);
    expect(ballPalette(30)).toBe(PALETTE_CYCLE[2]);
    expect(ballPalette(31)).toBe(PALETTE_CYCLE[3]);
    expect(ballPalette(40)).toBe(PALETTE_CYCLE[3]);
    expect(ballPalette(41)).toBe(PALETTE_CYCLE[4]);
    expect(ballPalette(45)).toBe(PALETTE_CYCLE[4]);
  });

  it('입체 광택 배경은 공의 기본 색을 포함한다', () => {
    const p = ballPalette(7);
    expect(ballGradient(p)).toContain(p.base);
    expect(ballGradient(p)).toContain('radial-gradient');
  });

  it('호 위의 여섯 점은 좌우 대칭이고 가운데가 가장 높다', () => {
    const pts = arcPositions(6);
    expect(pts).toHaveLength(6);
    for (let i = 0; i < 3; i++) {
      expect(pts[i].x).toBe(-pts[5 - i].x);
      expect(pts[i].y).toBe(pts[5 - i].y);
    }
    const middleY = Math.min(pts[2].y, pts[3].y);
    expect(middleY).toBeLessThan(pts[0].y);
    expect(pts.map((p) => p.x)).toEqual([...pts.map((p) => p.x)].sort((a, b) => a - b));
  });

  it('곡선 경로는 같은 입력에 항상 같은 값을 주고, 점을 이어 붙인 형태다', () => {
    const a = bellCurvePath();
    expect(a).toBe(bellCurvePath());
    expect(a.startsWith('M20 ')).toBe(true);
    expect(a.split('L').length).toBeGreaterThan(50);
    expect(dataWavePath()).toBe(dataWavePath());
    expect(dataWavePath().startsWith('M20 ')).toBe(true);
  });
});
