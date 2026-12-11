import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import buildManifest from '../app/manifest';
import { buildSaturdayReminderIcs, nextSaturdayAt } from '../lib/lotto/calendar';
import { MAX_FIXED } from '../lib/lotto/constants';
import { calculateLottoLedger, evaluateMonthlyBudget } from '../lib/lotto/ledger';
import {
  addPreset,
  MAX_PRESETS,
  parsePresetList,
  recent3DrawsExclude,
  removePreset,
  serializePresetList,
  top10HotExclude,
  validatePresetInput,
  applyPresetWithHistory,
  BUILTIN_PRESET_RECENT3,
  BUILTIN_PRESET_TOP10,
  clearNumbersWithHistory,
  createNumberFilterState,
  editNumberFilterManually,
  hasNumberFilterValues,
  undoNumberFilter,
  type NumberFilterState,
  type NumberPreset,
} from '../lib/lotto/presets';
import {
  buildWeeklyResultSummary,
  formatWeeklyResultText,
} from '../lib/lotto/weekly';
import {
  CALENDAR_REMINDER_NOTE,
  FAQ,
  FREE_ACCESS_NOTICE,
  GLOSSARY,
  PWA_INSTALL_GUIDE,
  QUICK_START_STEPS,
  REAL_WORLD_STEPS,
  SCREEN_GUIDE,
  searchGlossary,
} from '../lib/manual/content';
import type { Draw, PurchaseTicket } from '../lib/lotto/types';

/* ------------------------------------------------------------ 고정 픽스처 */

const PRIZES: (number | null)[] = [1000000000, 50000000, 1500000, 50000, 5000];

const draws: Draw[] = [
  { round: 1, date: '2026-01-03', numbers: [1, 2, 3, 4, 5, 6], bonus: 7, winAmounts: PRIZES, winners: [1, 10, 200, 5000, 150000], totalSales: 1000000000 },
  { round: 2, date: '2026-01-10', numbers: [1, 8, 9, 10, 11, 12], bonus: 13, winAmounts: PRIZES, winners: [1, 10, 200, 5000, 150000], totalSales: 1000000000 },
  { round: 3, date: '2026-01-17', numbers: [1, 14, 15, 16, 17, 18], bonus: 19, winAmounts: PRIZES, winners: [1, 10, 200, 5000, 150000], totalSales: 1000000000 },
  { round: 4, date: '2026-01-24', numbers: [20, 21, 22, 23, 24, 25], bonus: 26, winAmounts: PRIZES, winners: [1, 10, 200, 5000, 150000], totalSales: 1000000000 },
  { round: 5, date: '2026-01-31', numbers: [27, 28, 29, 30, 31, 32], bonus: 33, winAmounts: PRIZES, winners: [1, 10, 200, 5000, 150000], totalSales: 1000000000 },
];

function ticket(id: string, round: number, games: number[][], createdAt: string): PurchaseTicket {
  return {
    id,
    round,
    source: 'manual',
    games,
    gameSources: null,
    cost: games.length * 1000,
    memo: '',
    createdAt,
  };
}

/* ------------------------------------------------------------ 스마트 프리셋 */

describe('스마트 프리셋: 내장 계산기', () => {
  it('최근 3회 번호 제외는 가장 최근 3개 회차의 본번호만 오름차순 중복 없이 돌려준다', () => {
    const result = recent3DrawsExclude(draws);
    // 회차 3·4·5 의 본번호 합집합
    expect(result).toEqual([1, 14, 15, 16, 17, 18, 20, 21, 22, 23, 24, 25, 27, 28, 29, 30, 31, 32]);
    expect(result).not.toContain(7); // 보너스는 제외 대상이 아니다
    expect(result).not.toContain(2); // 회차 1 만 나온 번호
  });

  it('최다 출현 Top10 제외는 역대 가장 많이 나온 번호 10개를 고르고, 동률이면 작은 번호를 앞세운다', () => {
    const result = top10HotExclude(draws);
    expect(result).toHaveLength(10);
    expect(result).toContain(1); // 5회 중 3회 출현
    // 1은 3회, 나머지는 최대 1회 → 1 + 9개 (동률은 작은 번호 우선)
    expect(result[0]).toBe(1);
    expect(result).toEqual([...result].sort((a, b) => a - b));
  });

  it('회차 데이터가 없으면 빈 배열, Top10 은 데이터가 적어도 10개를 채운다', () => {
    expect(recent3DrawsExclude([])).toEqual([]);
    expect(top10HotExclude([])).toHaveLength(10);
  });
});

describe('스마트 프리셋: 사용자 프리셋 CRUD', () => {
  const fixedId = (id: string) => () => id;
  const fixedNow = new Date('2026-12-11T00:00:00Z');

  it('입력 검증: 이름 공백, 범위 밖 번호, 고정수·제외수 중복, 개수 초과를 막는다', () => {
    expect(validatePresetInput({ name: '   ', fixed: [], excluded: [] })).not.toBeNull();
    expect(validatePresetInput({ name: '가'.repeat(21), fixed: [], excluded: [] })).not.toBeNull();
    expect(validatePresetInput({ name: '정상', fixed: [0], excluded: [] })).not.toBeNull();
    expect(validatePresetInput({ name: '정상', fixed: [46], excluded: [] })).not.toBeNull();
    expect(validatePresetInput({ name: '정상', fixed: [5, 5], excluded: [] })).not.toBeNull();
    expect(validatePresetInput({ name: '정상', fixed: [1, 2, 3, 4, 5, 6].slice(0, MAX_FIXED + 1), excluded: [] })).not.toBeNull();
    expect(validatePresetInput({ name: '정상', fixed: [7], excluded: [7] })).toMatch(/동시에/);
    expect(validatePresetInput({ name: '정상', fixed: [7], excluded: [8] })).toBeNull();
  });

  it('추가는 정렬된 번호와 trim 된 이름으로 저장하고, 최대 5개를 넘기면 거부한다', () => {
    let list: NumberPreset[] = [];
    for (let i = 0; i < MAX_PRESETS; i++) {
      const r = addPreset(list, { name: `프리셋${i}`, fixed: [9, 3], excluded: [40, 2] }, { now: fixedNow, makeId: fixedId(`id${i}`) });
      expect(r.error).toBeNull();
      list = r.list;
    }
    expect(list).toHaveLength(MAX_PRESETS);
    expect(list[0].fixed).toEqual([3, 9]);
    expect(list[0].excluded).toEqual([2, 40]);

    const over = addPreset(list, { name: '여섯째', fixed: [], excluded: [] }, { now: fixedNow, makeId: fixedId('x') });
    expect(over.error).toMatch(/최대 5개/);
    expect(over.list).toBe(list);
  });

  it('같은 이름은 중복 저장되지 않는다', () => {
    const first = addPreset([], { name: '생일 피하기', fixed: [], excluded: [1] }, { now: fixedNow, makeId: fixedId('a') });
    const dup = addPreset(first.list, { name: ' 생일 피하기 ', fixed: [], excluded: [2] }, { now: fixedNow, makeId: fixedId('b') });
    expect(dup.error).toMatch(/이미/);
    expect(dup.list).toHaveLength(1);
  });

  it('삭제는 id 로 한 개만 지운다', () => {
    const a = addPreset([], { name: 'A', fixed: [], excluded: [] }, { now: fixedNow, makeId: fixedId('a') }).list;
    const b = addPreset(a, { name: 'B', fixed: [], excluded: [] }, { now: fixedNow, makeId: fixedId('b') }).list;
    expect(removePreset(b, 'a').map((p) => p.id)).toEqual(['b']);
  });

  it('저장 문자열은 왕복해도 같고, 깨진 JSON·잘못된 항목은 버린다', () => {
    const list = addPreset([], { name: '왕복', fixed: [4, 1], excluded: [30] }, { now: fixedNow, makeId: fixedId('r') }).list;
    expect(parsePresetList(serializePresetList(list))).toEqual(list);
    expect(parsePresetList(null)).toEqual([]);
    expect(parsePresetList('{not json')).toEqual([]);
    expect(parsePresetList('{"a":1}')).toEqual([]);
    const mixed = JSON.stringify([
      { id: 'ok', name: '정상', fixed: [1], excluded: [2], createdAt: fixedNow.toISOString() },
      { id: 'bad', name: '범위밖', fixed: [99], excluded: [], createdAt: fixedNow.toISOString() },
      { id: 'ok', name: '중복id', fixed: [], excluded: [], createdAt: fixedNow.toISOString() },
    ]);
    expect(parsePresetList(mixed).map((p) => p.id)).toEqual(['ok']);
  });
});

/* ------------------------------------------------------------ 가계부 */

describe('프리셋 되돌리기 · 초기화 상태 전환', () => {
  /** 사용자가 직접 입력한 고정수·제외수가 있는 시작 상태 */
  function withManualInput(): NumberFilterState {
    return editNumberFilterManually(createNumberFilterState(), '3, 9, 21', '40, 41');
  }

  it('수동 번호를 넣은 상태에서 프리셋을 적용하고 되돌리면 수동 번호가 100% 복원된다', () => {
    const manual = withManualInput();
    const applied = applyPresetWithHistory(manual, BUILTIN_PRESET_RECENT3, '3, 21', '1, 2, 5');
    expect(applied.current).toEqual({ fixed: '3, 21', excluded: '1, 2, 5', activePresetId: BUILTIN_PRESET_RECENT3 });

    const restored = undoNumberFilter(applied);
    expect(restored.current).toEqual({ fixed: '3, 9, 21', excluded: '40, 41', activePresetId: null });
    expect(restored.prevSnapshot).toBeNull();
  });

  it('활성화된 프리셋 칩을 한 번 더 탭하면 직전 상태로 돌아간다', () => {
    const manual = withManualInput();
    const applied = applyPresetWithHistory(manual, BUILTIN_PRESET_TOP10, '3, 9', '7, 8');
    const toggledOff = applyPresetWithHistory(applied, BUILTIN_PRESET_TOP10, '', '');
    expect(toggledOff.current).toEqual({ fixed: '3, 9, 21', excluded: '40, 41', activePresetId: null });
  });

  it('직전 상태가 없는 칩을 해제하면 빈 값이 된다', () => {
    const fresh = createNumberFilterState();
    const applied = applyPresetWithHistory(fresh, BUILTIN_PRESET_RECENT3, '', '1, 2');
    const toggledOff = applyPresetWithHistory(applied, BUILTIN_PRESET_RECENT3, '', '');
    expect(toggledOff.current).toEqual({ fixed: '', excluded: '', activePresetId: null });
  });

  it('다른 프리셋을 탭하면 활성 칩이 바뀌고, 되돌리기는 그 전 상태로 돌아간다', () => {
    const manual = withManualInput();
    const first = applyPresetWithHistory(manual, BUILTIN_PRESET_RECENT3, '3', '1');
    const second = applyPresetWithHistory(first, BUILTIN_PRESET_TOP10, '9', '7');
    expect(second.current.activePresetId).toBe(BUILTIN_PRESET_TOP10);
    expect(undoNumberFilter(second).current).toEqual(first.current);
  });

  it('[초기화]는 고정수·제외수를 모두 비우고, 직후 되돌리기로 초기화 전 값을 복원한다', () => {
    const manual = withManualInput();
    const applied = applyPresetWithHistory(manual, BUILTIN_PRESET_RECENT3, '3', '1, 2');
    const cleared = clearNumbersWithHistory(applied);
    expect(cleared.current).toEqual({ fixed: '', excluded: '', activePresetId: null });
    expect(hasNumberFilterValues(cleared)).toBe(false);

    const restored = undoNumberFilter(cleared);
    expect(restored.current).toEqual(applied.current);
  });

  it('이미 비어 있는 상태에서 초기화하면 상태가 바뀌지 않는다', () => {
    const fresh = createNumberFilterState();
    expect(clearNumbersWithHistory(fresh)).toBe(fresh);
  });

  it('입력란을 직접 고치면 활성 프리셋 표시가 해제된다', () => {
    const applied = applyPresetWithHistory(withManualInput(), BUILTIN_PRESET_RECENT3, '3', '1');
    const edited = editNumberFilterManually(applied, '3, 4', '1');
    expect(edited.current.activePresetId).toBeNull();
    expect(edited.current.fixed).toBe('3, 4');
  });

  it('같은 값으로 다시 입력된 경우 상태는 그대로다', () => {
    const manual = withManualInput();
    expect(editNumberFilterManually(manual, manual.current.fixed, manual.current.excluded)).toBe(manual);
  });
});

describe('가계부: 여러 회차 합계와 대기 분리', () => {
  const tickets: PurchaseTicket[] = [
    ticket('t1', 1, [[1, 2, 3, 4, 5, 6]], '2026-01-31T10:00:00+09:00'), // 1회 1등 한 게임
    ticket('t2', 1, [[1, 2, 3, 4, 5, 40], [10, 11, 12, 13, 14, 15]], '2026-01-31T11:00:00+09:00'), // 1회 3등 한 게임 + 낙첨
    ticket('t3', 6, [[7, 8, 9, 40, 41, 42]], '2026-02-07T10:00:00+09:00'), // 6회는 추첨 전
  ];
  const ledger = calculateLottoLedger(tickets, draws);

  it('구매 금액·당첨금·순손익·회수율을 여러 회차에 걸쳐 합산한다', () => {
    expect(ledger.totalSpent).toBe(4000);
    expect(ledger.totalWon).toBe(1000000000 + 1500000);
    expect(ledger.netProfit).toBe(ledger.totalWon - ledger.totalSpent);
    expect(ledger.roiPercent).toBeCloseTo((ledger.netProfit / ledger.totalSpent) * 100, 6);
  });

  it('추첨 전 회차는 대기 금액으로 따로 센다', () => {
    expect(ledger.pendingTicketCount).toBe(1);
    expect(ledger.pendingSpent).toBe(1000);
    expect(ledger.gamesPending).toBe(1);
    expect(ledger.roundsParticipated).toBeGreaterThanOrEqual(2);
  });

  it('월별 요약은 오름차순이고 같은 달 구매를 묶는다', () => {
    const jan = ledger.monthly.find((m) => m.month === '2026-01');
    expect(jan?.tickets).toBe(2);
    expect(jan?.spent).toBe(3000);
    expect(ledger.monthly.map((m) => m.month)).toEqual([...ledger.monthly.map((m) => m.month)].sort());
  });
});

describe('가계부: 월 예산 가드', () => {
  const tickets: PurchaseTicket[] = [
    ticket('a', 1, [[1, 2, 3, 4, 5, 6]], '2026-01-31T10:00:00+09:00'),
    ticket('b', 1, [[7, 8, 9, 10, 11, 12], [13, 14, 15, 16, 17, 18]], '2026-01-31T12:00:00+09:00'),
  ];
  const ledger = calculateLottoLedger(tickets, draws);

  it('한도 80% 이상이면 경고, 한도를 넘으면 초과로 표시한다', () => {
    const warn = evaluateMonthlyBudget(ledger, '2026-01', 2500);
    expect(warn.spent).toBe(3000);
    expect(warn.isExceeded).toBe(true);

    const under = evaluateMonthlyBudget(ledger, '2026-01', 10000);
    expect(under.isExceeded).toBe(false);
    expect(under.isWarning).toBe(false);
    expect(under.remaining).toBe(7000);

    const warning = evaluateMonthlyBudget(ledger, '2026-01', 3500);
    expect(warning.isWarning).toBe(true);
    expect(warning.isExceeded).toBe(false);
  });

  it('구매가 없는 달은 0원으로 보고 초과가 아니다', () => {
    const empty = evaluateMonthlyBudget(ledger, '2030-01', 100000);
    expect(empty.spent).toBe(0);
    expect(empty.isExceeded).toBe(false);
  });
});

/* ------------------------------------------------------------ 주간 결과 카드 */

describe('주간 당첨 결과 요약', () => {
  const tickets: PurchaseTicket[] = [
    ticket('w1', 1, [[1, 2, 3, 4, 5, 6], [40, 41, 42, 43, 44, 45]], '2026-01-10T10:00:00+09:00'), // 1등 + 낙첨
    ticket('w2', 1, [[1, 2, 3, 4, 5, 40]], '2026-01-10T12:00:00+09:00'), // 3등
    ticket('w3', 4, [[1, 2, 3, 4, 5, 6]], '2026-01-24T10:00:00+09:00'), // 다른 회차는 제외
  ];
  const summary = buildWeeklyResultSummary(tickets, draws[0]);

  it('회차 한 개만 집계하고 구매 금액·게임 수·영수증 수를 맞춘다', () => {
    expect(summary.round).toBe(1);
    expect(summary.receiptCount).toBe(2);
    expect(summary.gameCount).toBe(3);
    expect(summary.totalCost).toBe(3000);
  });

  it('등수별 개수와 총 당첨금·순손익·회수율을 계산한다', () => {
    expect(summary.rankCounts[1]).toBe(1);
    expect(summary.rankCounts[3]).toBe(1);
    expect(summary.rankCounts[0]).toBe(1);
    expect(summary.totalPrize).toBe(1000000000 + 1500000);
    expect(summary.netProfit).toBe(summary.totalPrize - 3000);
    expect(summary.roiPercent).toBeCloseTo((summary.netProfit / 3000) * 100, 6);
  });

  it('구매 기록이 없는 회차는 빈 요약을 돌려준다', () => {
    const none = buildWeeklyResultSummary(tickets, { ...draws[0], round: 99 });
    expect(none.gameCount).toBe(0);
    expect(none.best).toBeNull();
    expect(none.roiPercent).toBe(0);
  });

  it('베스트 게임은 가장 많이 맞힌 게임이고, 텍스트에 구매액과 회수율이 들어간다', () => {
    expect(summary.best?.matches).toBe(6);
    expect(summary.best?.rank).toBe(1);
    const text = formatWeeklyResultText(summary);
    expect(text).toContain('1회 주간 당첨 결과');
    expect(text).toContain('구매 3,000원');
    expect(text).toContain('회수율');
    expect(text).toContain('베스트 게임');
  });
});

/* ------------------------------------------------------------ 캘린더 (.ics) */

describe('토요일 알림 캘린더 (.ics)', () => {
  // 2026-12-09 은 수요일 → 다음 토요일은 12/12
  const wed = new Date(Date.UTC(2026, 11, 9, 0, 0, 0));
  const ics = buildSaturdayReminderIcs(wed);

  it('표준 VCALENDAR 구조이고 CRLF 로 끝난다', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('END:VCALENDAR');
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  });

  it('토요일 주간 반복 규칙을 두 일정 모두 담는다', () => {
    expect(ics.match(/RRULE:FREQ=WEEKLY;BYDAY=SA/g)).toHaveLength(2);
  });

  it('19:30 KST(10:30Z)와 21:05 KST(12:05Z) 시작 시각을 다음 토요일로 맞춘다', () => {
    expect(ics).toContain('DTSTART:20261212T103000Z');
    expect(ics).toContain('DTSTART:20261212T120500Z');
  });

  it('토요일 당일 정시가 지났으면 다음 주 토요일을 고른다', () => {
    const sat = new Date(Date.UTC(2026, 11, 12, 13, 0, 0));
    expect(nextSaturdayAt(sat, 10, 30).toISOString()).toBe('2026-12-19T10:30:00.000Z');
  });
});

/* ------------------------------------------------------------ PWA 매니페스트 */

describe('PWA 매니페스트', () => {
  const manifest = buildManifest();
  it('앱 이름, 독립 실행 표시, 시작 경로, 한국어 설정을 갖춘다', () => {
    expect(manifest.name).toContain('Lotto');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    expect(manifest.lang).toBe('ko');
  });

  it('선언된 아이콘 파일이 모두 public 폴더에 실제로 있다', () => {
    const root = path.resolve(__dirname, '..', 'public');
    expect(manifest.icons?.length ?? 0).toBeGreaterThan(0);
    for (const icon of manifest.icons ?? []) {
      expect(fs.existsSync(path.join(root, icon.src))).toBe(true);
    }
  });
});

/* ------------------------------------------------------------ 매뉴얼 키워드 */

describe('매뉴얼 데이터: 새 기능 키워드 포함', () => {
  const all = JSON.stringify({
    quick: QUICK_START_STEPS,
    real: REAL_WORLD_STEPS,
    screens: SCREEN_GUIDE,
    glossary: GLOSSARY,
    faq: FAQ,
    install: PWA_INSTALL_GUIDE,
    calendar: CALENDAR_REMINDER_NOTE,
    free: FREE_ACCESS_NOTICE,
  });

  it.each([
    ['복권방 마킹 모드'],
    ['스마트 프리셋'],
    ['주간 결과 카드'],
    ['가계부'],
    ['.ics'],
    ['홈 화면에 추가'],
  ])('키워드 "%s" 가 매뉴얼 데이터에 있다', (keyword) => {
    expect(all).toContain(keyword);
  });

  it('새 용어 검색이 동작한다', () => {
    expect(searchGlossary('프리셋').map((g) => g.term)).toContain('스마트 프리셋');
    expect(searchGlossary('wake lock').map((g) => g.term)).toContain('화면 꺼짐 방지 (Wake Lock)');
    expect(searchGlossary('회수율').map((g) => g.term)).toContain('회수율 (ROI)');
  });

  it('설치 안내는 iPhone 과 Android 두 가지를 모두 담는다', () => {
    expect(PWA_INSTALL_GUIDE.map((g) => g.device.split(' ')[0])).toEqual(['iPhone', 'Android']);
    for (const g of PWA_INSTALL_GUIDE) expect(g.steps.length).toBeGreaterThanOrEqual(3);
  });
});
