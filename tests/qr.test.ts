import { describe, expect, it } from 'vitest';
import { splitDuplicateGames, gameKey } from '../lib/lotto/feedback';
import { analyzeGame } from '../lib/lotto/postmortem';
import { makeDraw } from '../lib/lotto/parser';
import { decodeGameDigits, extractVParam, parseLottoQr } from '../lib/lotto/qr';
import { createLocalStore, type KeyValueStorage } from '../lib/storage';

function memoryKv(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

function expectOk(input: string) {
  const r = parseLottoQr(input);
  if (!r.ok) throw new Error(`expected ok, got: ${r.error}`);
  return r.receipt;
}

function expectError(input: string): string {
  const r = parseLottoQr(input);
  if (r.ok) throw new Error('expected an error');
  return r.error;
}

describe('동행복권 QR 파서', () => {
  it('parses a mixed three-game receipt with the trailing TR code ignored', () => {
    const receipt = expectOk('http://m.dhlottery.co.kr/?v=1254q010203040506m070809101112s1314151617181234567890');
    expect(receipt.round).toBe(1254);
    expect(receipt.games).toEqual([
      [1, 2, 3, 4, 5, 6],
      [7, 8, 9, 10, 11, 12],
      [13, 14, 15, 16, 17, 18],
    ]);
    expect(receipt.gameSources).toEqual(['auto', 'manual', 'semi_auto']);
    expect(receipt.source).toBe('mixed');
  });

  it('handles the winQr path variant with a zero-padded round', () => {
    const receipt = expectOk('https://m.dhlottery.co.kr/qr.do?method=winQr&v=0987q0512182433450000000000');
    expect(receipt.round).toBe(987);
    expect(receipt.games).toEqual([[5, 12, 18, 24, 33, 45]]);
    expect(receipt.source).toBe('auto');
  });

  it('accepts a bare v value pasted without the URL', () => {
    const receipt = expectOk('1254q010203040506');
    expect(receipt.round).toBe(1254);
    expect(receipt.games).toEqual([[1, 2, 3, 4, 5, 6]]);
  });

  it('uses a single source when every game is the same method', () => {
    const receipt = expectOk('http://m.dhlottery.co.kr/?v=1254m010203040506m070809101112');
    expect(receipt.source).toBe('manual');
    expect(receipt.gameSources).toEqual(['manual', 'manual']);
  });

  it('reads at most five games from a receipt', () => {
    const six = 'q010203040506'.repeat(6);
    const receipt = expectOk(`http://m.dhlottery.co.kr/?v=1254${six}`);
    expect(receipt.games).toHaveLength(5);
  });

  it('sorts numbers ascending inside a game', () => {
    expect(decodeGameDigits('451205182433')).toEqual({ numbers: [5, 12, 18, 24, 33, 45] });
    expect(expectOk('1254q450302010605').games[0]).toEqual([1, 2, 3, 5, 6, 45]);
  });

  it('reports a readable error for a non-lottery URL', () => {
    expect(expectError('https://example.com/page')).toContain('동행복권 QR 주소가 아닙니다');
    expect(extractVParam('   ')).toBeNull();
  });

  it('rejects numbers outside 1..45', () => {
    expect(expectError('1254q000102030405')).toContain('1~45');
    expect(expectError('1254q010203040546')).toContain('1~45');
  });

  it('rejects duplicate numbers inside a game', () => {
    expect(expectError('1254q010203040404')).toContain('중복');
  });

  it('reports a receipt with no games', () => {
    expect(expectError('http://m.dhlottery.co.kr/?v=1254')).toContain('인식된 게임이 없습니다');
  });

  it('names the failing game when a later block is invalid', () => {
    expect(expectError('1254q010203040506m000102030405')).toContain('2번째 게임');
  });
});

describe('게임 중복 등록 방지', () => {
  it('skips a game already registered for the same round, ignoring number order', async () => {
    const store = createLocalStore(memoryKv());
    await store.addTicket({ round: 1254, source: 'manual', games: [[1, 2, 3, 4, 5, 6]], cost: 1000, memo: '' });
    const tickets = await store.listTickets();

    const split = splitDuplicateGames(tickets, 1254, [
      [6, 5, 4, 3, 2, 1],
      [7, 8, 9, 10, 11, 12],
      [7, 8, 9, 10, 11, 12],
    ]);
    expect(split.fresh).toEqual([[7, 8, 9, 10, 11, 12]]);
    expect(split.freshIndex).toEqual([1]);
    expect(split.duplicateIndex).toEqual([0, 2]);
  });

  it('does not treat the same game in another round as a duplicate', async () => {
    const store = createLocalStore(memoryKv());
    await store.addTicket({ round: 1254, source: 'manual', games: [[1, 2, 3, 4, 5, 6]], cost: 1000, memo: '' });
    const tickets = await store.listTickets();
    expect(splitDuplicateGames(tickets, 1255, [[1, 2, 3, 4, 5, 6]]).fresh).toHaveLength(1);
  });

  it('produces an order-independent key', () => {
    expect(gameKey([6, 1, 3, 2, 5, 4])).toBe(gameKey([1, 2, 3, 4, 5, 6]));
  });
});

describe('postmortem bonus match', () => {
  it('flags a bonus hit when five numbers match and the bonus number is included', () => {
    const draw = makeDraw({ round: 300, numbers: [1, 2, 3, 4, 5, 6], bonus: 45 });
    const g = analyzeGame([1, 2, 3, 4, 5, 45], draw, new Set());
    expect(g.matches).toBe(5);
    expect(g.bonusHit).toBe(true);
    expect(g.rank).toBe(2);
    expect(g.tags).toEqual([]);
  });
});
