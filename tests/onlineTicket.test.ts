import { describe, expect, it } from 'vitest';
import {
  extractOnlineRound,
  gamesInLine,
  numbersInLine,
  parseOnlineTicketText,
  preprocessOnlineTicketPixels,
} from '../lib/lotto/onlineTicket';
import { parseGamesText } from '../lib/lotto/feedback';

/** 온라인 티켓 화면을 아이폰 라이브 텍스트로 복사한 모양 */
const LIVE_TEXT = `로또6/45 티켓 보기
1254회

발행일 2026/12/08 (화) 16:33:26
추첨일 2026/12/12
지급기한 2027/12/13

64655 60458 68750 20554 06023 59079

A 수동(낙첨) 11 21 32 36 41 44
B 수동(낙첨) 7 21 32 36 44 45
C 수동(낙첨) 19 22 24 34 41 45
D 수동(낙첨) 13 19 24 42 43 44
E 수동(5등) 18 21 26 36 41 43

당첨금액 합계 5,000 원

64655 60458 68750 20554 06023 59079`;

/** 같은 캡처를 실제 tesseract(eng, 숫자·A~E만) 로 읽은 결과 */
const OCR_TEXT = `EE645 E2 E

C
1254 3

64655 60458 68750 20554 06023 59079

A A   11 21 32 36 41 44
B 7 21 32 36 44 45
C4E4 19 22243441 45
D4EE 13 19 24 42 43 44
 465 18 21 26 364143

5000 2

64655 60458 68750 20554 06023 59079

EE  A 24`;

const EXPECTED = [
  [11, 21, 32, 36, 41, 44],
  [7, 21, 32, 36, 44, 45],
  [19, 22, 24, 34, 41, 45],
  [13, 19, 24, 42, 43, 44],
  [18, 21, 26, 36, 41, 43],
];

describe('온라인 티켓 번호 뽑기', () => {
  it('붙어 버린 4·6·8자리는 두 자리씩 나눈다', () => {
    expect(numbersInLine('3641')).toEqual([36, 41]);
    expect(numbersInLine('22243441')).toEqual([22, 24, 34, 41]);
    expect(numbersInLine('364143')).toEqual([36, 41, 43]);
  });

  it('나눠도 1~45가 안 되는 덩어리(일련번호·날짜)는 버린다', () => {
    expect(numbersInLine('4555')).toEqual([]);
    expect(numbersInLine('64655 60458 68750 20554 06023 59079')).toEqual([]);
    expect(numbersInLine('112132')).toEqual([11, 21, 32]);
  });

  it('한 글자 번호도 읽는다', () => {
    expect(numbersInLine('7 21 32 36 44 45')).toEqual([7, 21, 32, 36, 44, 45]);
  });
});

describe('온라인 티켓 회차 찾기', () => {
  it('"1254회" 를 읽는다', () => {
    expect(extractOnlineRound('로또6/45\n1254회')).toBe(1254);
  });

  it("OCR 이 '회'를 숫자로 붙여도 읽는다", () => {
    expect(extractOnlineRound('12543')).toBe(1254);
    expect(extractOnlineRound('1254 3')).toBe(1254);
  });

  it('연도·3자리 잡음보다 4자리 회차를 먼저 믿는다', () => {
    expect(extractOnlineRound('2026/12/08\nEE645 E2 E\n1254 3')).toBe(1254);
  });

  it('회차가 없으면 null', () => {
    expect(extractOnlineRound('A 수동 11 21 32 36 41 44')).toBeNull();
    expect(extractOnlineRound('')).toBeNull();
  });
});

describe('parseOnlineTicketText — 라이브 텍스트', () => {
  const parsed = parseOnlineTicketText(LIVE_TEXT);

  it('회차와 5게임을 모두 읽는다', () => {
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.receipt.round).toBe(1254);
    expect(parsed.receipt.games).toEqual(EXPECTED);
  });

  it('게임 방식은 수동으로 기록한다', () => {
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.source).toBe('manual');
    expect(parsed.receipt.playTypes).toEqual(['manual', 'manual', 'manual', 'manual', 'manual']);
    expect(parsed.receipt.gameSources).toEqual(['manual', 'manual', 'manual', 'manual', 'manual']);
  });

  it('경고 없이 깨끗하게 읽힌다', () => {
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.warnings).toBeUndefined();
  });
});

describe('parseOnlineTicketText — OCR 결과', () => {
  const parsed = parseOnlineTicketText(OCR_TEXT);

  it('잡음 줄이 많아도 회차를 찾는다', () => {
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.round).toBe(1254);
  });

  it('A~E 이름표가 깨지고 E 가 사라져도 5게임을 모두 읽는다', () => {
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.games).toEqual(EXPECTED);
  });
});

describe('parseOnlineTicketText — 잡음 붙은 게임 줄', () => {
  it('"B45", "CE4", "E4555", "DAE" 처럼 앞이 붙어도 번호 6개를 고른다', () => {
    const parsed = parseOnlineTicketText(
      ['1254회', 'B45 7 21 32 36 44 45', 'CE4 19 22 24 34 41 45', 'DAE 13 19 24 42 43 44', 'E4555 18 21 26 36 41 43'].join(
        '\n',
      ),
    );
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.games).toEqual(EXPECTED.slice(1));
  });

  it('"수동(5등)" 처럼 숫자가 섞인 상태 괄호를 앞잡음으로 버린다', () => {
    const parsed = parseOnlineTicketText('1254회\nE 수동(5등) 18 21 26 36 41 43');
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.games).toEqual([[18, 21, 26, 36, 41, 43]]);
  });

  it('번호가 6개보다 적은 게임 줄은 경고로 알리고 나머지는 살린다', () => {
    const parsed = parseOnlineTicketText('1254회\nA 11 21 32 36 41 44\nB 7 21 32');
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.games).toEqual([[11, 21, 32, 36, 41, 44]]);
    expect(parsed.receipt.warnings?.length).toBe(1);
  });
});

describe('parseOnlineTicketText — 구매 방식', () => {
  it('자동·반자동·수동이 섞이면 mixed 로 기록한다', () => {
    const parsed = parseOnlineTicketText(
      ['1254회', 'A 자동 1 2 3 4 5 6', 'B 반자동 7 8 9 10 11 12', 'C 수동 13 14 15 16 17 18'].join('\n'),
    );
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.playTypes).toEqual(['auto', 'semi', 'manual']);
    expect(parsed.receipt.gameSources).toEqual(['auto', 'semi_auto', 'manual']);
    expect(parsed.receipt.source).toBe('mixed');
  });

  it('모두 자동이면 자동 영수증으로 기록한다', () => {
    const parsed = parseOnlineTicketText('1254회\nA 자동 1 2 3 4 5 6\nB 자동 7 8 9 10 11 12');
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.source).toBe('auto');
    expect(parsed.receipt.gameSources).toEqual(['auto', 'auto']);
  });

  it('추첨 전 회차도 그대로 읽는다', () => {
    const parsed = parseOnlineTicketText('1255회\nA 자동 3 11 19 27 35 43');
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.round).toBe(1255);
    expect(parsed.receipt.games).toEqual([[3, 11, 19, 27, 35, 43]]);
  });
});

describe('parseOnlineTicketText — 오류', () => {
  it('빈 텍스트', () => {
    const parsed = parseOnlineTicketText('   \n  ');
    expect(parsed.ok).toBe(false);
  });

  it('회차를 못 찾으면 오류', () => {
    const parsed = parseOnlineTicketText('A 수동 11 21 32 36 41 44');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain('회차');
  });

  it('회차 범위를 벗어나면 오류', () => {
    const parsed = parseOnlineTicketText('9999회\nA 수동 11 21 32 36 41 44');
    expect(parsed.ok).toBe(false);
  });

  it('게임을 하나도 못 읽으면 오류', () => {
    const parsed = parseOnlineTicketText('1254회\n발행일 2026/12/08\n64655 60458 68750 20554 06023 59079');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain('게임');
  });
});

describe('parseOnlineTicketText — 한 줄에 게임 두 개가 붙은 경우', () => {
  it('6개가 넘는 번호는 뒤에서부터 6개씩 나눠 두 게임으로 살린다', () => {
    expect(gamesInLine([11, 21, 32, 36, 41, 44, 7, 21, 32, 36, 44, 45])).toEqual({
      games: [
        [11, 21, 32, 36, 41, 44],
        [7, 21, 32, 36, 44, 45],
      ],
      rest: [],
    });
  });

  it('이름표 잡음으로 남은 1~2개는 rest 로 돌린다', () => {
    expect(gamesInLine([4, 4, 19, 22, 24, 34, 41, 45])).toEqual({ games: [[19, 22, 24, 34, 41, 45]], rest: [4] });
  });

  it('OCR 이 A행과 B행을 한 줄로 붙여도 게임이 사라지지 않는다', () => {
    const parsed = parseOnlineTicketText('1254회\nA 11 21 32 36 41 44 B 7 21 32 36 44 45\nC 19 22 24 34 41 45');
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.games).toEqual([
      [11, 21, 32, 36, 41, 44],
      [7, 21, 32, 36, 44, 45],
      [19, 22, 24, 34, 41, 45],
    ]);
  });
});

describe('parseOnlineTicketText — 일부만 읽힌 줄 보존', () => {
  it('번호 5개만 읽힌 줄도 rows 에 남겨 확인 화면에서 채울 수 있게 한다', () => {
    const parsed = parseOnlineTicketText('1254회\nA 11 21 32 36 41 44\nE 수동(5등) 18 21 26 36 41');
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.receipt.games).toEqual([[11, 21, 32, 36, 41, 44]]);
    expect(parsed.rows).toEqual([
      { letter: 'A', numbers: [11, 21, 32, 36, 41, 44], game: [11, 21, 32, 36, 41, 44], playType: 'manual' },
      { letter: 'E', numbers: [18, 21, 26, 36, 41], game: null, playType: 'manual' },
    ]);
    expect(parsed.receipt.warnings?.[0]).toContain('E게임');
    expect(parsed.receipt.warnings?.[0]).toContain('5개');
  });

  it('이름표가 지워져도 번호 4개 이상인 줄은 일부 인식 줄로 남긴다', () => {
    const parsed = parseOnlineTicketText('1254회\n11 21 32 36 41 44\n18 21 26 36');
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.rows.map((r) => r.game)).toEqual([[11, 21, 32, 36, 41, 44], null]);
    expect(parsed.receipt.warnings).toHaveLength(1);
  });

  it('다 읽힌 티켓은 rows 하나하나가 게임과 같다', () => {
    const parsed = parseOnlineTicketText(LIVE_TEXT);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.rows.map((r) => r.game)).toEqual(EXPECTED);
    expect(parsed.rows.map((r) => r.letter)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(parsed.receipt.warnings).toBeUndefined();
  });
});

describe('preprocessOnlineTicketPixels — 공과 흰 글씨', () => {
  /** 회색 공 두 개가 맞닿은 작은 캡처를 만든다 (공 안의 글씨는 흰색) */
  function makeBalls(width: number, height: number): Uint8ClampedArray {
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    const paint = (cx: number, cy: number, r: number, rgb: [number, number, number]) => {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (Math.hypot(x - cx, y - cy) > r) continue;
          const p = (y * width + x) * 4;
          data[p] = rgb[0];
          data[p + 1] = rgb[1];
          data[p + 2] = rgb[2];
        }
      }
    };
    // 반지름 10짜리 회색 공 두 개를 1px 틈으로 붙여 놓는다
    paint(14, 15, 10, [120, 120, 120]);
    paint(35, 15, 10, [120, 120, 120]);
    // 공 안의 흰 숫자 ('1' 모양)
    for (let y = 10; y < 21; y++) {
      for (let x = 39; x < 42; x++) {
        const p = (y * width + x) * 4;
        data[p] = 255;
        data[p + 1] = 255;
        data[p + 2] = 255;
      }
    }
    return data;
  }

  it('공 안의 흰 글씨는 검정으로 바뀌고 배경은 그대로 흰색이다', () => {
    const width = 50;
    const height = 30;
    const data = makeBalls(width, height);
    preprocessOnlineTicketPixels(data, width, height);
    const at = (x: number, y: number) => data[(y * width + x) * 4];
    expect(at(40, 15)).toBe(0); // 공 안의 글씨
    expect(at(2, 2)).toBe(255); // 바깥 배경
    expect(at(25, 2)).toBe(255); // 두 공 사이 위쪽 배경
  });
});

describe('parseGamesText — 영수증·티켓 줄 붙여넣기', () => {
  it('"A 수동(낙첨) 11 21 ..." 줄도 번호 6개로 읽는다', () => {
    const { games, errors } = parseGamesText('A 수동(낙첨) 11 21 32 36 41 44\nB 자동 7 21 32 36 44 45');
    expect(errors).toEqual([]);
    expect(games).toEqual([
      [11, 21, 32, 36, 41, 44],
      [7, 21, 32, 36, 44, 45],
    ]);
  });

  it('"(5등)" 처럼 숫자가 든 상태 괄호는 번호로 세지 않는다', () => {
    const { games, errors } = parseGamesText('E 수동(5등) 18 21 26 36 41 43');
    expect(errors).toEqual([]);
    expect(games).toEqual([[18, 21, 26, 36, 41, 43]]);
  });

  it('번호만 있는 기존 입력 방식도 그대로 동작한다', () => {
    const { games, errors } = parseGamesText('3, 14, 22, 31, 40, 44\n5 9 17 23 35 41\n1,2,3');
    expect(games).toHaveLength(2);
    expect(errors).toHaveLength(1);
  });

  it('범위를 벗어난 번호는 오류로 남긴다', () => {
    const { games, errors } = parseGamesText('A 수동 11 21 32 36 41 46');
    expect(games).toHaveLength(0);
    expect(errors).toHaveLength(1);
  });
});
