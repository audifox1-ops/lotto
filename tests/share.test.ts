import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../lib/lotto/rng';
import { randomCombination } from '../lib/lotto/recommender';
import {
  APP_SHARE_TITLE,
  appShareNotice,
  buildAppShareText,
  buildShareUrl,
  decodeSharePayload,
  encodeSharePayload,
  formatReceiptKakao,
  formatReceiptMemo,
  shareTextOrCopy,
} from '../lib/lotto/share';

const fifty = () => {
  const rng = createRng(20261210);
  return Array.from({ length: 50 }, () => randomCombination(rng));
};

describe('공유 링크', () => {
  it('50게임 링크는 2,000자 미만이고 왕복 복원된다', () => {
    const games = fifty();
    const url = buildShareUrl('https://example.com', '/', { round: 1200, mode: 'D', games });
    expect(url.length).toBeLessThan(2000);
    const decoded = decodeSharePayload(url.slice(url.indexOf('?')));
    expect(decoded).not.toBeNull();
    expect(decoded!.round).toBe(1200);
    expect(decoded!.mode).toBe('D');
    expect(decoded!.games).toEqual(games.map((g) => [...g].sort((a, b) => a - b)));
  });

  it('모드 D 와 51게임 이상은 규칙에 따라 처리된다', () => {
    const games = fifty();
    expect(decodeSharePayload(encodeSharePayload({ round: 1, mode: 'D', games: games.slice(0, 3) }))).not.toBeNull();
    const tooMany = [...games, randomCombination(createRng(1))];
    expect(decodeSharePayload(encodeSharePayload({ round: 1, mode: 'D', games: tooMany }))).toBeNull();
  });

  it('기존 A/B/C/manual 링크는 계속 복원된다 (하위 호환)', () => {
    for (const mode of ['A', 'B', 'C', 'manual']) {
      const p = { round: 10, mode, games: [[1, 2, 3, 4, 5, 6]] };
      expect(decodeSharePayload(encodeSharePayload(p))?.mode).toBe(mode);
    }
  });
});

describe('용지 단위 복사 텍스트', () => {
  const slips = [
    [[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12]],
    [[13, 14, 15, 16, 17, 18]],
  ];

  it('메모 복사는 장별 머리글과 A~E 슬롯을 포함한다', () => {
    const text = formatReceiptMemo(1200, 'D', slips);
    expect(text).toContain('[1장 · 2,000원]');
    expect(text).toContain('[2장 · 1,000원]');
    expect(text).toContain('A 01 - 02 - 03 - 04 - 05 - 06');
    expect(text).toContain('B 07 - 08 - 09 - 10 - 11 - 12');
  });

  it('카카오 복사도 장 단위로 나눠 쓴다', () => {
    const text = formatReceiptKakao(1200, 'D', slips);
    expect(text).toContain('[1장 · 2,000원]');
    expect(text).toContain('A 01 · 02 · 03 · 04 · 05 · 06');
  });

  it('장이 하나뿐이면 장 머리글 없이 간단히 쓴다', () => {
    const text = formatReceiptMemo(1200, 'D', [[[1, 2, 3, 4, 5, 6]]]);
    expect(text).not.toContain('장 ·');
    expect(text).toContain('A 01 - 02 - 03 - 04 - 05 - 06');
  });
});

describe('앱 공유 문구', () => {
  it('앱 이름과 현재 주소로 짧은 소개를 만든다', () => {
    expect(buildAppShareText('https://lotto-sigma-flame.vercel.app')).toBe(
      `${APP_SHARE_TITLE}\nhttps://lotto-sigma-flame.vercel.app`,
    );
    expect(APP_SHARE_TITLE).toContain('Lotto Quant Lab');
    expect(APP_SHARE_TITLE).not.toMatch(/당첨\s*보장/);
  });

  it('복사·실패에만 안내 문구를 돌려주고 공유·취소는 조용하다', () => {
    expect(appShareNotice('copied')).toContain('복사');
    expect(appShareNotice('failed')).toContain('공유하지 못했습니다');
    expect(appShareNotice('shared')).toBeNull();
    expect(appShareNotice('cancelled')).toBeNull();
  });
});

describe('shareTextOrCopy', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('OS 공유가 있으면 title·text·url 을 함께 넘긴다', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share });
    const outcome = await shareTextOrCopy('소개', '제목', 'https://example.com');
    expect(outcome).toBe('shared');
    expect(share).toHaveBeenCalledWith({ title: '제목', text: '소개', url: 'https://example.com' });
  });

  it('url 이 없으면 기존처럼 title 과 text 만 넘긴다', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share });
    const outcome = await shareTextOrCopy('소개', '제목');
    expect(outcome).toBe('shared');
    expect(share).toHaveBeenCalledWith({ title: '제목', text: '소개' });
  });

  it('공유 시트를 닫으면 cancelled 이고 클립보드로 넘어가지 않는다', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError'));
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share, clipboard: { writeText } });
    const outcome = await shareTextOrCopy('소개', '제목', 'https://example.com');
    expect(outcome).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('OS 공유가 없으면 클립보드에 복사하고, 본문에 없는 주소는 함께 넣는다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const outcome = await shareTextOrCopy('소개', '제목', 'https://example.com');
    expect(outcome).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('소개\nhttps://example.com');
  });

  it('이미 본문에 주소가 있으면 중복해 붙이지 않는다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const text = buildAppShareText('https://example.com');
    const outcome = await shareTextOrCopy(text, APP_SHARE_TITLE, 'https://example.com');
    expect(outcome).toBe('copied');
    expect(writeText).toHaveBeenCalledWith(text);
  });

  it('클립보드 복사도 실패하면 failed', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    expect(await shareTextOrCopy('소개', '제목')).toBe('failed');
  });
});
