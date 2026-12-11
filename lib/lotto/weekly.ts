import { gradeNumbers, prizeFor } from './grading';
import { RANK_LABEL } from './constants';
import type { Draw, PurchaseTicket } from './types';

/**
 * 주간 당첨 결과 요약 (순수 계산 + 공유용 텍스트).
 * 대상은 한 회차의 구매 영수증이다. 회수율은 가계부와 같은 정의((당첨금 − 구매액) ÷ 구매액)를 쓴다.
 */

export interface WeeklyBestGame {
  numbers: number[];
  rank: 0 | 1 | 2 | 3 | 4 | 5;
  matches: number;
  bonusHit: boolean;
  ticketId: string;
}

export interface WeeklyResultSummary {
  round: number;
  drawDate: string | null;
  receiptCount: number;
  gameCount: number;
  totalCost: number;
  /** index 0 = 낙첨 게임 수, 1~5 = 1~5등 게임 수 */
  rankCounts: [number, number, number, number, number, number];
  totalPrize: number;
  netProfit: number;
  /** netProfit ÷ totalCost × 100. 구매액이 없으면 0 */
  roiPercent: number;
  /** 일치 개수가 가장 많은 게임 (동률이면 보너스 일치, 먼저 등록된 순). 게임이 없으면 null */
  best: WeeklyBestGame | null;
}

export function buildWeeklyResultSummary(tickets: PurchaseTicket[], draw: Draw): WeeklyResultSummary {
  const mine = tickets.filter((t) => t.round === draw.round);
  const rankCounts: WeeklyResultSummary['rankCounts'] = [0, 0, 0, 0, 0, 0];
  let gameCount = 0;
  let totalCost = 0;
  let totalPrize = 0;
  let best: WeeklyBestGame | null = null;

  for (const ticket of mine) {
    totalCost += Number.isFinite(ticket.cost) ? ticket.cost : 0;
    for (const game of ticket.games) {
      gameCount += 1;
      const grade = gradeNumbers(game, draw);
      rankCounts[grade.rank] += 1;
      totalPrize += prizeFor(grade.rank, draw);
      const candidate: WeeklyBestGame = {
        numbers: game,
        rank: grade.rank,
        matches: grade.matches,
        bonusHit: grade.bonusHit,
        ticketId: ticket.id,
      };
      if (
        best === null ||
        candidate.matches > best.matches ||
        (candidate.matches === best.matches && candidate.bonusHit && !best.bonusHit)
      ) {
        best = candidate;
      }
    }
  }

  const netProfit = totalPrize - totalCost;
  return {
    round: draw.round,
    drawDate: draw.date,
    receiptCount: mine.length,
    gameCount,
    totalCost,
    rankCounts,
    totalPrize,
    netProfit,
    roiPercent: totalCost > 0 ? (netProfit / totalCost) * 100 : 0,
    best,
  };
}

const won = (krw: number) => `${Math.round(krw).toLocaleString('ko-KR')}원`;
const signedWon = (krw: number) => `${krw >= 0 ? '+' : '−'}${Math.abs(Math.round(krw)).toLocaleString('ko-KR')}원`;
const pad = (n: number) => String(n).padStart(2, '0');

/** 카카오톡·메모장에 붙여 넣기 좋은 정렬 텍스트. */
export function formatWeeklyResultText(s: WeeklyResultSummary): string {
  const ranks = [1, 2, 3, 4, 5].map((r) => `${RANK_LABEL[r]} ${s.rankCounts[r]}`).join(' · ');
  const lines = [
    `🎱 로또 ${s.round}회 주간 당첨 결과`,
    `영수증 ${s.receiptCount}장 · ${s.gameCount}게임 · 구매 ${won(s.totalCost)}`,
    `${ranks} · 낙첨 ${s.rankCounts[0]}`,
    `총 당첨금 ${won(s.totalPrize)} · 순손익 ${signedWon(s.netProfit)} · 회수율 ${s.roiPercent.toFixed(1)}%`,
  ];
  if (s.best) {
    const bonus = s.best.bonusHit ? ' + 보너스' : '';
    lines.push(`베스트 게임: ${s.best.numbers.map(pad).join(' · ')} (${s.best.matches}개 일치${bonus}, ${RANK_LABEL[s.best.rank]})`);
  }
  lines.push('', '※ 로또는 매 회차 독립 추첨이며 당첨을 보장하지 않습니다.');
  return lines.join('\n');
}
