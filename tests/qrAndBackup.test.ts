import { describe, expect, it } from 'vitest';
import { BACKUP_FORMAT, buildBackupJson, parseBackupJson, type BackupData } from '../lib/backup';
import {
  CONTINUOUS_SCAN_COOLDOWN_MS,
  createScanGate,
  parseLottoQr,
  playTypeOfGame,
  receiptKey,
} from '../lib/lotto/qr';
import { mergePresetsForRestore, MAX_PRESETS, type NumberPreset } from '../lib/lotto/presets';
import { normalizeMonthlyBudget, MONTHLY_BUDGET_MIN_KRW } from '../lib/lotto/ledger';
import { shouldShowIosStorageNotice } from '../lib/platform';
import type { Draw, PurchaseTicket } from '../lib/lotto/types';

/* ------------------------------------------------------------ 공통 픽스처 */

/** 자동(q)·수동(m)·반자동(s)이 섞인 5게임 영수증 QR 주소. 체크 코드 꼬리는 무시되어야 한다. */
const MIXED_V =
  '1254' +
  'q010203040506' +
  'm070809101112' +
  's131415161718' +
  'q202122232425' +
  'm303132333435' +
  'TR9Z8';
const MIXED_URL = `http://m.dhlottery.co.kr/?v=${MIXED_V}`;

const DRAW: Draw = {
  round: 1253,
  date: '2026-12-05',
  numbers: [6, 12, 16, 20, 32, 41],
  bonus: 18,
  winAmounts: [1681434985, null, null, null, null],
  winners: [16, null, null, null, null],
  totalSales: null,
  autoWinners: 9,
};

const TICKET: PurchaseTicket = {
  id: 't1',
  round: 1254,
  source: 'mixed',
  games: [
    [1, 2, 3, 4, 5, 6],
    [7, 8, 9, 10, 11, 12],
  ],
  gameSources: ['auto', 'manual'],
  playTypes: ['auto', 'manual'],
  cost: 2000,
  memo: 'QR 영수증 입력',
  createdAt: '2026-12-10T09:00:00.000Z',
};

const PRESET: NumberPreset = {
  id: 'preset-a',
  name: '내 조합',
  fixed: [3, 9],
  excluded: [1, 2],
  createdAt: '2026-12-10T09:00:00.000Z',
};

const BASE_DATA: BackupData = {
  draws: [DRAW],
  purchase_tickets: [TICKET],
  feedback_logs: [],
  saved_picks: [],
  learning_settings: { learningStrength: 0.5, resetAfterRound: 0 },
};

/** 백업 JSON 의 data 항목을 직접 고쳐 구버전·잘못된 파일을 만든다. */
function withData(source: BackupData, patch: (data: Record<string, unknown>) => void): string {
  const obj = JSON.parse(buildBackupJson(source, '2026-12-11T00:00:00.000Z')) as { data: Record<string, unknown> };
  patch(obj.data);
  return JSON.stringify(obj);
}

/* ------------------------------------------------------------ QR: q/m/s 혼합 파싱 */

describe('QR 영수증: 자동·수동·반자동 혼합 파싱', () => {
  it('q/m/s 가 섞인 5게임 URL 을 회차·번호·구매 방식 그대로 해석한다', () => {
    const r = parseLottoQr(MIXED_URL);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.receipt.round).toBe(1254);
    expect(r.receipt.games).toEqual([
      [1, 2, 3, 4, 5, 6],
      [7, 8, 9, 10, 11, 12],
      [13, 14, 15, 16, 17, 18],
      [20, 21, 22, 23, 24, 25],
      [30, 31, 32, 33, 34, 35],
    ]);
    expect(r.receipt.gameSources).toEqual(['auto', 'manual', 'semi_auto', 'auto', 'manual']);
    expect(r.receipt.playTypes).toEqual(['auto', 'manual', 'semi', 'auto', 'manual']);
    expect(r.receipt.source).toBe('mixed');
  });

  it('playTypes 는 gameSources 와 같은 길이·같은 순서로 만들어진다', () => {
    const r = parseLottoQr(MIXED_URL);
    if (!r.ok) throw new Error('파싱 실패');
    expect(r.receipt.playTypes).toHaveLength(r.receipt.gameSources.length);
    r.receipt.gameSources.forEach((s, i) => {
      const expected = s === 'semi_auto' ? 'semi' : s;
      expect(r.receipt.playTypes[i]).toBe(expected);
    });
  });

  it('한 가지 방식만 있으면 source 는 그 방식이고 playTypes 도 모두 같다', () => {
    const r = parseLottoQr('http://m.dhlottery.co.kr/?v=0987q010203040506q070809101112');
    if (!r.ok) throw new Error('파싱 실패');
    expect(r.receipt.round).toBe(987);
    expect(r.receipt.source).toBe('auto');
    expect(r.receipt.playTypes).toEqual(['auto', 'auto']);
  });

  it('게임은 최대 5개까지만 읽는다', () => {
    const blocks = ['q010203040506', 'm070809101112', 's131415161718', 'q192021222324', 'm252627282930', 's313233343536'];
    const r = parseLottoQr(`1254${blocks.join('')}`);
    if (!r.ok) throw new Error('파싱 실패');
    expect(r.receipt.games).toHaveLength(5);
    expect(r.receipt.playTypes).toHaveLength(5);
  });

  it('번호가 45를 넘으면 게임 위치와 함께 오류를 돌려준다', () => {
    const r = parseLottoQr('1254q010203040546');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain('1번째 게임');
  });

  it('동행복권 주소가 아니면 오류를 돌려준다', () => {
    const r = parseLottoQr('https://example.com/page');
    expect(r.ok).toBe(false);
  });
});

describe('구매 방식 조회 (playTypeOfGame)', () => {
  it('명시된 playTypes 를 먼저 쓴다', () => {
    expect(playTypeOfGame({ playTypes: ['semi', 'auto'], gameSources: ['manual', 'manual'] }, 0)).toBe('semi');
  });

  it('playTypes 가 없으면 gameSources 에서 만든다 (Supabase 저장 구매도 배지가 나온다)', () => {
    expect(playTypeOfGame({ gameSources: ['semi_auto', 'manual'] }, 0)).toBe('semi');
    expect(playTypeOfGame({ gameSources: ['semi_auto', 'manual'] }, 1)).toBe('manual');
  });

  it('구분 정보가 없는 수동 입력 게임은 null 이다', () => {
    expect(playTypeOfGame({ gameSources: null }, 0)).toBeNull();
  });
});

/* ------------------------------------------------------------ 연속 스캔 중복 차단 */

describe('연속 스캔 중복 차단 (createScanGate)', () => {
  it('같은 QR 은 2.5초 안에 다시 들어와도 한 번만 받는다', () => {
    const gate = createScanGate();
    expect(gate.accept(MIXED_URL, 0)).toBe(true);
    expect(gate.accept(MIXED_URL, 1000)).toBe(false);
    expect(gate.accept(MIXED_URL, CONTINUOUS_SCAN_COOLDOWN_MS - 1)).toBe(false);
  });

  it('쿨다운이 지나면 같은 QR 도 다시 받는다 (저장 완료 전)', () => {
    const gate = createScanGate();
    expect(gate.accept(MIXED_URL, 0)).toBe(true);
    expect(gate.accept(MIXED_URL, CONTINUOUS_SCAN_COOLDOWN_MS)).toBe(true);
  });

  it('등록이 끝난 영수증은 세션 안에서 쿨다운이 지나도 다시 받지 않는다', () => {
    const gate = createScanGate();
    expect(gate.accept(MIXED_URL, 0)).toBe(true);
    gate.markDone(MIXED_URL);
    expect(gate.accept(MIXED_URL, 60_000)).toBe(false);
  });

  it('다른 영수증은 바로 받는다', () => {
    const gate = createScanGate();
    const other = `http://m.dhlottery.co.kr/?v=1254q010203040506m070809101112`;
    expect(gate.accept(MIXED_URL, 0)).toBe(true);
    gate.markDone(MIXED_URL);
    expect(gate.accept(other, 100)).toBe(true);
  });

  it('같은 게임 조합이 다른 주소 형식으로 와도 같은 영수증으로 본다', () => {
    const a = 'http://m.dhlottery.co.kr/?v=1254q010203040506m070809101112';
    const b = '  1254q010203040506m070809101112  ';
    expect(receiptKey(a)).toBe(receiptKey(b));
    const gate = createScanGate();
    gate.markDone(a);
    expect(gate.accept(b, 0)).toBe(false);
  });

  it('빈 문자열은 받지 않는다', () => {
    expect(createScanGate().accept('   ', 0)).toBe(false);
  });
});

/* ------------------------------------------------------------ 백업: 프리셋·월간 예산 */

describe('JSON 백업: 번호 프리셋·월간 예산 왕복', () => {
  it('프리셋과 월간 예산이 손실 없이 돌아온다', () => {
    const data: BackupData = { ...BASE_DATA, number_presets: [PRESET], monthly_budget: 150_000 };
    const r = parseBackupJson(buildBackupJson(data, '2026-12-11T00:00:00.000Z'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.number_presets).toEqual([PRESET]);
    expect(r.value.monthly_budget).toBe(150_000);
  });

  it('예산을 해제(null)한 상태도 그대로 돌아온다', () => {
    const data: BackupData = { ...BASE_DATA, number_presets: [], monthly_budget: null };
    const r = parseBackupJson(buildBackupJson(data, '2026-12-11T00:00:00.000Z'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.monthly_budget).toBeNull();
    expect(r.value.number_presets).toEqual([]);
  });

  it('구매 게임별 자동·수동·반자동 구분(playTypes)도 왕복된다', () => {
    const r = parseBackupJson(buildBackupJson(BASE_DATA, '2026-12-11T00:00:00.000Z'));
    if (!r.ok) throw new Error(r.error);
    expect(r.value.purchase_tickets[0].playTypes).toEqual(['auto', 'manual']);
  });

  it('구버전 백업(프리셋·예산 필드 없음)도 오류 없이 읽고, 두 항목을 만들지 않는다', () => {
    const oldFile = withData(BASE_DATA, (d) => {
      delete d.number_presets;
      delete d.monthly_budget;
    });
    const r = parseBackupJson(oldFile);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect('number_presets' in r.value).toBe(false);
    expect('monthly_budget' in r.value).toBe(false);
    expect(r.value.draws).toHaveLength(1);
    expect(r.value.purchase_tickets).toHaveLength(1);
  });

  it('구버전 구매 기록(playTypes 없음)도 그대로 읽는다', () => {
    const oldTicket = withData(
      { ...BASE_DATA, purchase_tickets: [{ ...TICKET, playTypes: undefined }] },
      () => undefined,
    );
    const r = parseBackupJson(oldTicket);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.purchase_tickets[0].playTypes).toBeUndefined();
  });

  it('형식이 틀린 프리셋이 하나라도 있으면 파일 전체를 거부한다', () => {
    const bad = withData(BASE_DATA, (d) => {
      d.number_presets = [{ ...PRESET, fixed: [99] }];
    });
    const r = parseBackupJson(bad);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain('번호 프리셋');
  });

  it('고정수와 제외수가 겹치는 프리셋은 거부한다', () => {
    const bad = withData(BASE_DATA, (d) => {
      d.number_presets = [{ ...PRESET, fixed: [3], excluded: [3] }];
    });
    expect(parseBackupJson(bad).ok).toBe(false);
  });

  it('프리셋이 최대 개수를 넘으면 거부한다', () => {
    const many = Array.from({ length: MAX_PRESETS + 1 }, (_, i) => ({ ...PRESET, id: `p${i}`, name: `프리셋${i}` }));
    const bad = withData(BASE_DATA, (d) => {
      d.number_presets = many;
    });
    expect(parseBackupJson(bad).ok).toBe(false);
  });

  it('최소 금액보다 작은 예산은 거부한다', () => {
    const bad = withData(BASE_DATA, (d) => {
      d.monthly_budget = MONTHLY_BUDGET_MIN_KRW - 1;
    });
    const r = parseBackupJson(bad);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain('월간 예산');
  });

  it('구매 게임 수와 맞지 않는 playTypes 는 거부한다', () => {
    const bad = withData(BASE_DATA, (d) => {
      const tickets = d.purchase_tickets as Array<Record<string, unknown>>;
      tickets[0].playTypes = ['auto'];
    });
    expect(parseBackupJson(bad).ok).toBe(false);
  });
});

describe('백업 복원 시 프리셋 병합 (mergePresetsForRestore)', () => {
  it('같은 이름의 프리셋은 건너뛰고, 새 이름만 더한다', () => {
    const existing = [PRESET];
    const incoming: NumberPreset[] = [
      { ...PRESET, id: 'other-id' },
      { ...PRESET, id: 'new-id', name: '새 조합' },
    ];
    const merged = mergePresetsForRestore(existing, incoming);
    expect(merged.added).toBe(1);
    expect(merged.list.map((p) => p.name)).toEqual(['내 조합', '새 조합']);
  });

  it('최대 개수를 넘지 않는다', () => {
    const existing = Array.from({ length: MAX_PRESETS - 1 }, (_, i) => ({ ...PRESET, id: `e${i}`, name: `기존${i}` }));
    const incoming = [
      { ...PRESET, id: 'x1', name: '추가1' },
      { ...PRESET, id: 'x2', name: '추가2' },
    ];
    const merged = mergePresetsForRestore(existing, incoming);
    expect(merged.list).toHaveLength(MAX_PRESETS);
    expect(merged.added).toBe(1);
  });

  it('id 가 겹치면 새 id 를 붙여 충돌을 피한다', () => {
    const merged = mergePresetsForRestore([PRESET], [{ ...PRESET, name: '다른 이름' }]);
    expect(merged.list[1].id).not.toBe(PRESET.id);
  });
});

describe('월간 예산 값 검사 (normalizeMonthlyBudget)', () => {
  it('null 은 해제, 최소 금액 이상의 숫자는 반올림해서 통과한다', () => {
    expect(normalizeMonthlyBudget(null)).toBeNull();
    expect(normalizeMonthlyBudget(120_000.4)).toBe(120_000);
  });

  it('최소 금액 미만, 숫자가 아닌 값은 undefined', () => {
    expect(normalizeMonthlyBudget(MONTHLY_BUDGET_MIN_KRW - 1)).toBeUndefined();
    expect(normalizeMonthlyBudget('100000')).toBeUndefined();
    expect(normalizeMonthlyBudget(Number.NaN)).toBeUndefined();
  });
});

describe('iOS 7일 저장 안내 표시 조건 (shouldShowIosStorageNotice)', () => {
  const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1';
  const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; SM-S911N) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';

  it('아이폰 브라우저 탭에서는 보인다', () => {
    expect(shouldShowIosStorageNotice({ userAgent: IPHONE_SAFARI, isStandalone: false, dismissed: false })).toBe(true);
  });

  it('홈 화면에 설치한 앱(standalone)에서는 보이지 않는다', () => {
    expect(shouldShowIosStorageNotice({ userAgent: IPHONE_SAFARI, isStandalone: true, dismissed: false })).toBe(false);
  });

  it('닫기를 누른 뒤에는 다시 보이지 않는다', () => {
    expect(shouldShowIosStorageNotice({ userAgent: IPHONE_SAFARI, isStandalone: false, dismissed: true })).toBe(false);
  });

  it('안드로이드 등 iOS 가 아니면 보이지 않는다', () => {
    expect(shouldShowIosStorageNotice({ userAgent: ANDROID_CHROME, isStandalone: false, dismissed: false })).toBe(false);
  });
});

// 백업 형식 상수가 바뀌었는지 함께 확인한다.
describe('백업 형식', () => {
  it('형식 이름과 버전은 그대로 1 이다 (구버전 호환)', () => {
    const obj = JSON.parse(buildBackupJson(BASE_DATA, '2026-12-11T00:00:00.000Z')) as { format: string; version: number };
    expect(obj.format).toBe(BACKUP_FORMAT);
    expect(obj.version).toBe(1);
  });
});
