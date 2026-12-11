import { describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT,
  buildBackupJson,
  parseBackupJson,
  selectNewPicks,
  selectNewTickets,
  type BackupData,
} from '../lib/backup';
import type { Draw, PurchaseTicket, SavedPick } from '../lib/lotto/types';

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
  source: 'manual',
  games: [
    [1, 2, 3, 4, 5, 6],
    [7, 8, 9, 10, 11, 12],
  ],
  gameSources: null,
  cost: 2000,
  memo: '',
  createdAt: '2026-12-10T09:00:00.000Z',
};

const PICK: SavedPick = {
  id: 'p1',
  targetRound: 1254,
  mode: 'A',
  numbers: [3, 9, 15, 27, 33, 44],
  memo: '',
  createdAt: '2026-12-10T09:05:00.000Z',
};

const DATA: BackupData = {
  draws: [DRAW],
  purchase_tickets: [TICKET],
  feedback_logs: [],
  saved_picks: [PICK],
  learning_settings: { learningStrength: 0.5, resetAfterRound: 0 },
};

/** 백업 JSON 안의 data 항목을 직접 바꿔 잘못된 파일을 만든다. */
function withData(patch: (data: Record<string, unknown>) => void): string {
  const obj = JSON.parse(buildBackupJson(DATA, '2026-12-11T00:00:00.000Z')) as { data: Record<string, unknown> };
  patch(obj.data);
  return JSON.stringify(obj);
}

describe('전체 데이터 백업 · 복원', () => {
  it('만든 백업을 다시 읽으면 모든 항목이 같은 값으로 돌아온다', () => {
    const r = parseBackupJson(buildBackupJson(DATA, '2026-12-11T00:00:00.000Z'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.draws).toEqual([DRAW]);
    expect(r.value.purchase_tickets).toEqual([TICKET]);
    expect(r.value.saved_picks).toEqual([PICK]);
    expect(r.value.learning_settings).toEqual(DATA.learning_settings);
  });

  it('백업 파일에는 형식 이름과 버전이 들어 있다', () => {
    const obj = JSON.parse(buildBackupJson(DATA, '2026-12-11T00:00:00.000Z')) as Record<string, unknown>;
    expect(obj.format).toBe(BACKUP_FORMAT);
    expect(obj.version).toBe(1);
    expect(obj.exportedAt).toBe('2026-12-11T00:00:00.000Z');
  });

  it('JSON 이 아닌 파일은 거부한다', () => {
    const r = parseBackupJson('이건 JSON 이 아닙니다');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('읽을 수 없습니다');
  });

  it('다른 앱의 JSON 은 백업 파일이 아니라고 거부한다', () => {
    const r = parseBackupJson(JSON.stringify({ hello: 'world' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('백업 파일이 아닙니다');
  });

  it('지원하지 않는 버전은 거부한다', () => {
    const obj = JSON.parse(buildBackupJson(DATA, '2026-12-11T00:00:00.000Z')) as Record<string, unknown>;
    obj.version = 99;
    const r = parseBackupJson(JSON.stringify(obj));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('버전');
  });

  it('회차의 번호가 중복되면 파일 전체를 거부하고 위치를 알려 준다', () => {
    const text = withData((data) => {
      (data.draws as Record<string, unknown>[])[0].numbers = [6, 6, 16, 20, 32, 41];
    });
    const r = parseBackupJson(text);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain('회차 1번째 항목');
      expect(r.error).toContain('중복');
    }
  });

  it('구매 게임이 여섯 개가 아니면 거부한다', () => {
    const text = withData((data) => {
      (data.purchase_tickets as Record<string, unknown>[])[0].games = [[1, 2, 3, 4, 5]];
    });
    const r = parseBackupJson(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('구매 내역 1번째 항목');
  });

  it('학습 강도는 0~1 범위로 고쳐서 읽는다', () => {
    const text = withData((data) => {
      data.learning_settings = { learningStrength: 3, resetAfterRound: -2 };
    });
    const r = parseBackupJson(text);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.learning_settings).toEqual({ learningStrength: 1, resetAfterRound: 0 });
  });
});

describe('복원 시 중복 걸러내기', () => {
  it('저장소에 이미 같은 구매 내역이 있으면 다시 넣지 않는다', () => {
    const copy = { ...TICKET, id: 'other-id', createdAt: '2026-12-11T00:00:00.000Z' };
    expect(selectNewTickets([TICKET], [copy])).toEqual([]);
  });

  it('백업 안에서 겹치는 구매 내역은 한 번만 남긴다', () => {
    expect(selectNewTickets([], [TICKET, { ...TICKET, id: 'dup' }])).toHaveLength(1);
  });

  it('새로운 구매 내역은 그대로 남긴다', () => {
    const other = { ...TICKET, round: 1255 };
    expect(selectNewTickets([TICKET], [other])).toEqual([other]);
  });

  it('보관함도 내용이 같으면 한 번만 넣는다', () => {
    expect(selectNewPicks([PICK], [{ ...PICK, id: 'x', createdAt: '' }])).toEqual([]);
    expect(selectNewPicks([], [PICK, { ...PICK, id: 'y' }])).toHaveLength(1);
  });
});
