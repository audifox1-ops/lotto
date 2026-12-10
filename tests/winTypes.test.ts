import { describe, expect, it } from 'vitest';
import { decodeWinTypeHtml, fetchWinTypeSafe, parseWinTypeFromHtml, winTypeUrl } from '../lib/lotto/winTypeHtml.mjs';
import {
  applyWinType,
  ensureWinTypeColumns,
  parseTsv,
  selectTargets,
  serializeTsv,
  winColumnIndexes,
} from '../scripts/enrich-win-types.mjs';

describe('배출 방식 HTML 파싱', () => {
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

  it('결측: 일부만 있으면 있는 값만 채우고 나머지는 키를 만들지 않는다', () => {
    expect(parseWinTypeFromHtml('자동 4')).toEqual({ autoWinners: 4 });
  });

  it('결측: 빈 문자열, 관련 없는 HTML, null 은 빈 객체', () => {
    expect(parseWinTypeFromHtml('')).toEqual({});
    expect(parseWinTypeFromHtml('<html><body>점검 중입니다</body></html>')).toEqual({});
    expect(parseWinTypeFromHtml(null as unknown as string)).toEqual({});
  });

  it('회차 상세 주소는 byWin 페이지 형식이다', () => {
    expect(winTypeUrl(1253)).toBe('https://www.dhlottery.co.kr/gameResult.do?method=byWin&drwNo=1253');
  });

  it('EUC-KR 바이트를 올바르게 디코딩한다 ("회차" = C8 B8 C2 F7)', () => {
    expect(decodeWinTypeHtml(new Uint8Array([0xc8, 0xb8, 0xc2, 0xf7]))).toBe('회차');
  });

  it('UTF-8 바이트도 디코딩한다', () => {
    expect(decodeWinTypeHtml(new TextEncoder().encode('자동 8'))).toBe('자동 8');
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

  it('정상 응답은 배출 방식 값을 돌려준다', async () => {
    const ok = (async () =>
      new Response('<td>자동 8</td><td>수동 3</td><td>반자동 1</td>', { status: 200 })) as unknown as typeof fetch;
    await expect(fetchWinTypeSafe(1, { fetchImpl: ok })).resolves.toEqual({
      autoWinners: 8,
      manualWinners: 3,
      semiAutoWinners: 1,
    });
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
    const all = selectTargets(table).map((t) => t.round);
    expect(all).toEqual([1, 2, 3]);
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
    applyWinType(table, target.rowIndex, { autoWinners: 8, manualWinners: 3, semiAutoWinners: 1 });
    const text = serializeTsv(table);
    const reread = parseTsv(text);
    const idx = winColumnIndexes(reread);
    const row = reread.rows.find((r) => r[0] === '1');
    expect(row?.[idx.autoWinners]).toBe('8');
    expect(row?.[idx.manualWinners]).toBe('3');
    expect(row?.[idx.semiAutoWinners]).toBe('1');
    // 다른 회차는 그대로 빈 칸
    const other = reread.rows.find((r) => r[0] === '2');
    expect(other?.[idx.autoWinners]).toBe('');
  });

  it('부분 결과(자동만 확인)는 있는 값만 기록하고 나머지 칸은 비워 둔다', () => {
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
});
