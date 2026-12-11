import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeWinTypeHtml, fetchWinTypeDiagnosed, fetchWinTypeSafe, parseWinTypeFromHtml, winTypeUrl } from '../lib/lotto/winTypeHtml.mjs';
import { fetchLt645Round, lt645Url, parseLt645Payload, readWinType } from '../lib/lotto/lt645.mjs';
import {
  applyWinType,
  ensureWinTypeColumns,
  fetchWithRetry,
  formatDebugLine,
  parseTsv,
  selectTargets,
  serializeTsv,
  shouldWriteTable,
  summarizeFailures,
  winColumnIndexes,
} from '../scripts/enrich-win-types.mjs';

/** 실제 동행복권 응답을 그대로 저장한 스냅샷 (2026-12-11 확인) */
const SNAP_1253 = JSON.parse(readFileSync(new URL('./fixtures/lt645-1253.json', import.meta.url), 'utf8'));
const SNAP_1 = JSON.parse(readFileSync(new URL('./fixtures/lt645-1.json', import.meta.url), 'utf8'));
const SNAP_UNDRAWN = JSON.parse(readFileSync(new URL('./fixtures/lt645-1254-undrawn.json', import.meta.url), 'utf8'));

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json;charset=UTF-8' } });

/** 호출 횟수를 세는 가짜 fetch */
function countingFetch(factory: () => Response | Promise<Response>) {
  let calls = 0;
  const impl = (async () => {
    calls += 1;
    return factory();
  }) as unknown as typeof fetch;
  return { impl, calls: () => calls };
}

describe('lt645 응답 스냅샷 (1253회차, 실제 응답)', () => {
  it('당첨번호·보너스·추첨일·총 판매액을 읽는다', () => {
    const r = parseLt645Payload(SNAP_1253, 1253);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.record.numbers).toEqual([6, 12, 16, 20, 32, 41]);
    expect(r.record.bonus).toBe(18);
    expect(r.record.date).toBe('2026-12-05');
    expect(r.record.totalSales).toBe(115131506000);
  });

  it('1등 1인당 당첨금과 인원을 등수 순서대로 읽는다', () => {
    const r = parseLt645Payload(SNAP_1253, 1253);
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.record.winAmounts[0]).toBe(1681434985);
    expect(r.record.winners[0]).toBe(16);
    expect(r.record.winners[4]).toBe(2664568);
  });

  it('1등 배출 방식은 자동 9 · 수동 6 · 반자동 1 이고 합계가 1등 인원 16과 같다', () => {
    const r = parseLt645Payload(SNAP_1253, 1253);
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.record.winType).toEqual({ autoWinners: 9, manualWinners: 6, semiAutoWinners: 1 });
    expect(r.record.winTypeReason).toBeNull();
  });

  it('1회차(1등 없음)는 배출 방식이 모두 0으로 기록된다', () => {
    const r = parseLt645Payload(SNAP_1, 1);
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.record.winType).toEqual({ autoWinners: 0, manualWinners: 0, semiAutoWinners: 0 });
  });

  it('추첨 전 회차는 list 가 비어 있어 not_drawn 이다', () => {
    expect(parseLt645Payload(SNAP_UNDRAWN, 1254)).toEqual({ kind: 'not_drawn' });
  });

  it('요청한 회차와 응답 회차가 다르면 오류로 본다', () => {
    const r = parseLt645Payload(SNAP_1253, 1252);
    expect(r.kind).toBe('error');
  });

  it('주소는 lt645 결과 엔드포인트이고 회차 번호를 붙인다', () => {
    expect(lt645Url(1253)).toBe('https://www.dhlottery.co.kr/lt645/selectPstLt645Info.do?srchDir=center&srchLtEpsd=1253');
    expect(winTypeUrl(1253)).toBe(lt645Url(1253));
  });
});

describe('배출 방식 규칙 (winType0 과 합계 검증)', () => {
  const base = { winType0: 0, winType1: 9, winType2: 6, winType3: 1, rnk1WnNope: 16 };

  it('규칙에 맞으면 값을 돌려준다', () => {
    expect(readWinType(base).winType).toEqual({ autoWinners: 9, manualWinners: 6, semiAutoWinners: 1 });
  });

  it('winType0 이 0이 아니면 세부 값을 버리고 사유를 남긴다', () => {
    const r = readWinType({ ...base, winType0: 1 });
    expect(r.winType).toBeNull();
    expect(r.reason).toContain('winType0=1');
  });

  it('세 값의 합이 1등 인원과 다르면 세부 값을 버린다 (잘못된 칸 오염 방지)', () => {
    const r = readWinType({ ...base, rnk1WnNope: 15 });
    expect(r.winType).toBeNull();
    expect(r.reason).toContain('합계 16 ≠ 1등 인원 15');
  });

  it('숫자가 아닌 값이 있으면 세부 값을 버린다', () => {
    expect(readWinType({ ...base, winType2: '6' }).winType).toBeNull();
  });
});

describe('가져오기 결과 분류 (fetchLt645Round)', () => {
  it('정상 JSON 은 ok 와 기록을 돌려준다', async () => {
    const r = await fetchLt645Round(1253, { fetchImpl: (async () => jsonResponse(SNAP_1253)) as unknown as typeof fetch });
    expect(r.kind).toBe('ok');
  });

  it('추첨 전 회차는 not_drawn', async () => {
    const r = await fetchLt645Round(1254, { fetchImpl: (async () => jsonResponse(SNAP_UNDRAWN)) as unknown as typeof fetch });
    expect(r.kind).toBe('not_drawn');
  });

  it('리다이렉트는 따라가지 않고 위치와 함께 오류로 보고한다 (옛 주소의 302 → errorPage)', async () => {
    const redirect = (async () =>
      new Response(null, { status: 302, headers: { location: 'https://www.dhlottery.co.kr/errorPage' } })) as unknown as typeof fetch;
    const r = await fetchLt645Round(1249, { fetchImpl: redirect });
    expect(r.kind).toBe('error');
    if (r.kind !== 'error') return;
    expect(r.reason).toContain('HTTP 302');
    expect(r.reason).toContain('/errorPage');
    expect(r.http.status).toBe(302);
  });

  it('JSON 이 아닌 HTML 응답은 오류(차단·점검 가능성)로 본다', async () => {
    const html = (async () => new Response('<html>점검 중</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })) as unknown as typeof fetch;
    const r = await fetchLt645Round(1249, { fetchImpl: html });
    expect(r.kind).toBe('error');
    if (r.kind === 'error') expect(r.reason).toContain('JSON 이 아닌');
  });

  it('타임아웃은 timeout 표시와 함께 오류로 본다', async () => {
    const slow = (async () => {
      const e = new Error('The operation was aborted due to timeout');
      e.name = 'TimeoutError';
      throw e;
    }) as unknown as typeof fetch;
    const r = await fetchLt645Round(1249, { fetchImpl: slow });
    expect(r.kind).toBe('error');
    if (r.kind === 'error') expect(r.timeout).toBe(true);
  });
});

describe('배출 방식 가져오기 (호환 함수)', () => {
  it('스냅샷으로 자동·수동·반자동을 돌려준다', async () => {
    const fetchImpl = (async () => jsonResponse(SNAP_1253)) as unknown as typeof fetch;
    await expect(fetchWinTypeSafe(1253, { fetchImpl })).resolves.toEqual({ autoWinners: 9, manualWinners: 6, semiAutoWinners: 1 });
  });

  it('진단 함수는 HTTP 정보와 종류를 함께 돌려준다', async () => {
    const fetchImpl = (async () => jsonResponse(SNAP_1253)) as unknown as typeof fetch;
    const d = await fetchWinTypeDiagnosed(1253, { fetchImpl });
    expect(d.ok).toBe(true);
    expect(d.http.status).toBe(200);
  });

  it('네트워크 실패 시 예외 없이 빈 객체를 돌려준다', async () => {
    const failing = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    await expect(fetchWinTypeSafe(1, { fetchImpl: failing })).resolves.toEqual({});
  });

  it('HTTP 오류나 차단 응답은 빈 객체를 돌려준다', async () => {
    const blocked = (async () => new Response('forbidden', { status: 403 })) as unknown as typeof fetch;
    await expect(fetchWinTypeSafe(1, { fetchImpl: blocked })).resolves.toEqual({});
  });
});

describe('재시도 정책', () => {
  it('추첨 전 회차는 재시도하지 않는다', async () => {
    const f = countingFetch(() => jsonResponse(SNAP_UNDRAWN));
    const r = await fetchWithRetry(1254, { retries: 2, delayMs: 0, fetchImpl: f.impl });
    expect(r.kind).toBe('not_drawn');
    expect(f.calls()).toBe(1);
  });

  it('네트워크·HTTP 오류는 재시도한 뒤 실패로 끝낸다', async () => {
    const f = countingFetch(() => new Response('', { status: 503 }));
    const r = await fetchWithRetry(1249, { retries: 2, delayMs: 0, fetchImpl: f.impl });
    expect(r.ok).toBe(false);
    expect(r.kind).toBe('error');
    expect(f.calls()).toBe(3);
    expect(r.attempts).toBe(3);
  });

  it('재시도 중 성공하면 그 값을 쓴다', async () => {
    let n = 0;
    const f = countingFetch(() => {
      n += 1;
      return n < 2 ? new Response('', { status: 500 }) : jsonResponse(SNAP_1253);
    });
    const r = await fetchWithRetry(1253, { retries: 2, delayMs: 0, fetchImpl: f.impl });
    expect(r.ok).toBe(true);
    expect(r.counts).toEqual({ autoWinners: 9, manualWinners: 6, semiAutoWinners: 1 });
  });
});

describe('구형 HTML 표기 파싱 (호환용)', () => {
  it('기본 표기: "자동8 수동3 반자동1"', () => {
    expect(parseWinTypeFromHtml('<p>자동8 수동3 반자동1</p>')).toEqual({
      autoWinners: 8,
      manualWinners: 3,
      semiAutoWinners: 1,
    });
  });

  it('표기 변형: 명 단위, 콜론, 천 단위 콤마, 순서가 바뀐 경우', () => {
    const html = '<span>반자동 : 1명</span> <span>수동 3명</span> <span>자동: 1,234명</span>';
    expect(parseWinTypeFromHtml(html)).toEqual({ autoWinners: 1234, manualWinners: 3, semiAutoWinners: 1 });
  });

  it('표 구조(태그 사이에 라벨과 값이 나뉜 경우)도 인식한다', () => {
    const html = '<table><tr><th>자동</th><td>8</td></tr><tr><th>수동</th><td>3</td></tr><tr><th>반자동</th><td>1</td></tr></table>';
    expect(parseWinTypeFromHtml(html)).toEqual({ autoWinners: 8, manualWinners: 3, semiAutoWinners: 1 });
  });

  it('"반자동" 의 "자동" 을 자동으로 잘못 세지 않는다', () => {
    const r = parseWinTypeFromHtml('반자동 7');
    expect(r.semiAutoWinners).toBe(7);
    expect(r.autoWinners).toBeUndefined();
  });

  it('차단 페이지의 "자동 접속" 같은 문구는 숫자가 없으므로 값으로 잡히지 않는다', () => {
    expect(parseWinTypeFromHtml('잠시만 기다리시면 자동 접속됩니다.')).toEqual({});
  });

  it('결측: 빈 문자열, 관련 없는 HTML, null 은 빈 객체', () => {
    expect(parseWinTypeFromHtml('')).toEqual({});
    expect(parseWinTypeFromHtml('<html><body>점검 중입니다</body></html>')).toEqual({});
    expect(parseWinTypeFromHtml(null as unknown as string)).toEqual({});
  });

  it('EUC-KR 바이트를 올바르게 디코딩한다 ("회차" = C8 B8 C2 F7)', () => {
    expect(decodeWinTypeHtml(new Uint8Array([0xc8, 0xb8, 0xc2, 0xf7]))).toBe('회차');
  });

  it('UTF-8 바이트도 디코딩한다', () => {
    expect(decodeWinTypeHtml(new TextEncoder().encode('자동 8'))).toBe('자동 8');
  });
});

describe('TSV 보강 변환 (CLI 로직)', () => {
  const SAMPLE = [
    '회차\tdrwNoDate\tn1\tn2\tn3\tn4\tn5\tn6\tbonus\tfirstWinamnt\tfirstPrzwnerCo\ttotSellamnt',
    '3\t2002-12-28\t1\t2\t3\t4\t5\t6\t7\t100\t2\t1000',
    '2\t2002-12-21\t8\t9\t10\t11\t12\t13\t14\t100\t3\t1000',
    '1\t2002-12-14\t15\t16\t17\t18\t19\t20\t21\t100\t1\t1000',
  ].join('\n');

  it('배출 방식 열이 없으면 헤더 끝에 추가하고 모든 행에 빈 칸을 채운다', () => {
    const table = ensureWinTypeColumns(parseTsv(SAMPLE));
    expect(table.header.slice(-3)).toEqual(['autoWinners', 'manualWinners', 'semiAutoWinners']);
    for (const row of table.rows) expect(row).toHaveLength(table.header.length);
  });

  it('이미 있는 열은 중복 추가하지 않는다', () => {
    const once = ensureWinTypeColumns(parseTsv(SAMPLE));
    const twice = ensureWinTypeColumns(once);
    expect(twice.header.length).toBe(once.header.length);
  });

  it('보강 대상은 빈 칸이 있는 회차만, 범위와 개수 제한을 적용해 고른다', () => {
    const table = ensureWinTypeColumns(parseTsv(SAMPLE));
    expect(selectTargets(table).map((t) => t.round)).toEqual([1, 2, 3]);
    expect(selectTargets(table, { from: 2 }).map((t) => t.round)).toEqual([2, 3]);
    expect(selectTargets(table, { to: 2 }).map((t) => t.round)).toEqual([1, 2]);
    expect(selectTargets(table, { limit: 1 }).map((t) => t.round)).toEqual([1]);
  });

  it('값이 모두 채워진 회차는 건너뛰고, --force 면 다시 포함한다', () => {
    const table = ensureWinTypeColumns(parseTsv(SAMPLE));
    const idx = winColumnIndexes(table);
    const first = table.rows.findIndex((r) => r[0] === '1');
    for (const col of ['autoWinners', 'manualWinners', 'semiAutoWinners'] as const) {
      table.rows[first][idx[col]] = '1';
    }
    expect(selectTargets(table).map((t) => t.round)).toEqual([2, 3]);
    expect(selectTargets(table, { force: true }).map((t) => t.round)).toEqual([1, 2, 3]);
  });

  it('값을 기록하면 해당 칸만 바뀌고 직렬화 후 다시 읽어도 유지된다', () => {
    const table = ensureWinTypeColumns(parseTsv(SAMPLE));
    const target = selectTargets(table)[0];
    applyWinType(table, target.rowIndex, { autoWinners: 9, manualWinners: 6, semiAutoWinners: 1 });
    const reread = parseTsv(serializeTsv(table));
    const idx = winColumnIndexes(reread);
    const row = reread.rows.find((r) => r[0] === '1');
    expect(row?.[idx.autoWinners]).toBe('9');
    expect(row?.[idx.manualWinners]).toBe('6');
    expect(row?.[idx.semiAutoWinners]).toBe('1');
    const other = reread.rows.find((r) => r[0] === '2');
    expect(other?.[idx.autoWinners]).toBe('');
  });

  it('부분 결과는 있는 값만 기록하고 나머지 칸은 비워 둔다', () => {
    const table = ensureWinTypeColumns(parseTsv(SAMPLE));
    applyWinType(table, 1, { autoWinners: 5 });
    const idx = winColumnIndexes(table);
    expect(table.rows[1][idx.autoWinners]).toBe('5');
    expect(table.rows[1][idx.manualWinners]).toBe('');
  });

  it('TSV 는 열 구조와 행 수를 유지한다 (직렬화 왕복)', () => {
    const table = ensureWinTypeColumns(parseTsv(SAMPLE));
    const again = parseTsv(serializeTsv(table));
    expect(again.header).toEqual(table.header);
    expect(again.rows).toHaveLength(table.rows.length);
  });

  it('직렬화 결과는 CR 없이 LF 줄바꿈만 쓴다 (OS와 무관하게 diff 가 생기지 않는다)', () => {
    const table = ensureWinTypeColumns(parseTsv(SAMPLE.replace(/\n/g, '\r\n')));
    const text = serializeTsv(table);
    expect(text.includes('\r')).toBe(false);
    expect(text.endsWith('\n')).toBe(true);
  });
});

describe('파일 덮어쓰기 방어와 진단 출력', () => {
  it('채운 값이 0건이면 파일을 쓰지 않는다', () => {
    expect(shouldWriteTable({ filled: 0 })).toBe(false);
  });

  it('채운 값이 1건 이상이면 쓴다', () => {
    expect(shouldWriteTable({ filled: 1 })).toBe(true);
  });

  it('--debug 한 줄에 HTTP 상태와 리다이렉트 위치, 결과를 담는다', () => {
    const line = formatDebugLine(1249, {
      counts: {},
      ok: false,
      kind: 'error',
      reason: 'HTTP 302 → https://www.dhlottery.co.kr/errorPage',
      http: { status: 302, location: 'https://www.dhlottery.co.kr/errorPage' },
      attempts: 3,
    });
    expect(line).toContain('1249회');
    expect(line).toContain('HTTP 302');
    expect(line).toContain('errorPage');
    expect(line).toContain('시도 3회');
  });

  it('실패 사유를 건수별로 묶어 많은 순서로 정리한다', () => {
    const summary = summarizeFailures([
      { round: 1, reason: 'A' },
      { round: 2, reason: 'B' },
      { round: 3, reason: 'A' },
    ]);
    expect(summary).toEqual([
      { reason: 'A', n: 2 },
      { reason: 'B', n: 1 },
    ]);
  });
});
