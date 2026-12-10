import { COST_PER_GAME } from './constants';
import type { Draw, GradeResult, SavedPick } from './types';

/**
 * 한 게임의 등수 판별.
 * 1등: 6개 일치 / 2등: 5개 + 보너스 / 3등: 5개 / 4등: 4개 / 5등: 3개 / 그 외 낙첨.
 */
export function gradeNumbers(numbers: number[], winning: { numbers: number[]; bonus: number }): GradeResult {
  const winSet = new Set(winning.numbers);
  const matches = numbers.filter((n) => winSet.has(n)).length;
  const bonusHit = numbers.includes(winning.bonus);
  let rank: GradeResult['rank'] = 0;
  if (matches === 6) rank = 1;
  else if (matches === 5 && bonusHit) rank = 2;
  else if (matches === 5) rank = 3;
  else if (matches === 4) rank = 4;
  else if (matches === 3) rank = 5;
  return { rank, matches, bonusHit };
}

/** 해당 회차의 등수별 1인당 당첨금. 낙첨이면 0. 당첨금 정보가 없으면 0 으로 센다. */
export function prizeFor(rank: number, draw: Draw): number {
  if (rank === 0) return 0;
  return draw.winAmounts[rank - 1] ?? 0;
}

export interface PickGrade {
  pick: SavedPick;
  /** 대상 회차가 아직 없으면 pending */
  status: 'pending' | 'graded';
  grade: GradeResult | null;
  prize: number;
}

export interface RoiSummary {
  games: number;
  cost: number;
  prize: number;
  /** (당첨금 - 비용) / 비용 * 100 */
  roiPercent: number;
  /** index = 등수 (0 낙첨 ~ 5등) */
  rankCounts: number[];
}

/** 저장된 추천 조합을 실제 당첨 번호와 대조해 등수와 가상 수익률을 계산한다. */
export function gradePicks(
  picks: SavedPick[],
  drawsByRound: Map<number, Draw>,
): { rows: PickGrade[]; summary: RoiSummary } {
  const rows: PickGrade[] = picks.map((pick) => {
    const draw = drawsByRound.get(pick.targetRound);
    if (!draw) return { pick, status: 'pending', grade: null, prize: 0 };
    const grade = gradeNumbers(pick.numbers, draw);
    return { pick, status: 'graded', grade, prize: prizeFor(grade.rank, draw) };
  });

  const graded = rows.filter((r) => r.status === 'graded' && r.grade);
  const cost = graded.length * COST_PER_GAME;
  const prize = graded.reduce((acc, r) => acc + r.prize, 0);
  const rankCounts = [0, 0, 0, 0, 0, 0];
  for (const r of graded) rankCounts[r.grade!.rank] += 1;

  return {
    rows,
    summary: {
      games: graded.length,
      cost,
      prize,
      roiPercent: cost > 0 ? ((prize - cost) / cost) * 100 : 0,
      rankCounts,
    },
  };
}
