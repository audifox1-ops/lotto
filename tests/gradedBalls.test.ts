import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GradedBallRow } from '../components/ui';
import type { Draw } from '../lib/lotto/types';

/** 1254회 (2026-12-12): 24 33 36 39 41 43 · 보너스 23 */
const DRAW_1254: Draw = {
  round: 1254,
  date: '2026-12-12',
  numbers: [24, 33, 36, 39, 41, 43],
  bonus: 23,
  winAmounts: [null, null, null, null, 5000],
  winners: [null, null, null, null, 1],
  totalSales: null,
};

const render = (props: Parameters<typeof GradedBallRow>[0]) => renderToStaticMarkup(createElement(GradedBallRow, props));

describe('GradedBallRow 렌더', () => {
  it('맞은 본번호는 에메랄드 링, 나머지는 흐리게 그린다', () => {
    const html = render({ numbers: [11, 21, 36, 41, 44, 45], draw: DRAW_1254 });
    expect(html.match(/ring-emerald-500/g)).toHaveLength(2);
    expect(html.match(/opacity-35/g)).toHaveLength(4);
    expect(html).toContain('aria-label="36번 당첨 번호 일치"');
    expect(html).toContain('aria-label="11번 불일치"');
  });

  it('보너스는 파란 링으로 구분한다', () => {
    const html = render({ numbers: [23, 24, 33, 36, 39, 41], draw: DRAW_1254 });
    expect(html).toContain('ring-blue-500');
    expect(html).toContain('aria-label="23번 보너스 번호 일치"');
    expect(html.match(/ring-emerald-500/g)).toHaveLength(5);
  });

  it('±1 근접 번호는 점선 테두리로 흐리게 표시한다', () => {
    const html = render({ numbers: [32, 36, 44, 45, 46, 47], draw: DRAW_1254, near: [32, 44] });
    expect(html.match(/outline-dashed/g)).toHaveLength(2);
    expect(html).toContain('aria-label="32번 당첨 번호 ±1 근접"');
  });

  it('추첨 전(draw 없음)에는 흐리게 하지 않고 밝은 공으로 그린다', () => {
    const html = render({ numbers: [11, 21, 32, 36, 41, 44] });
    expect(html).not.toContain('opacity-35');
    expect(html).not.toContain('ring-emerald-500');
    expect(html).toContain('11');
  });
});
