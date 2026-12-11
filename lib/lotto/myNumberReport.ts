import { NUM_MAX, PICK_COUNT } from './constants';
import {
  comboFeatures,
  inspectCombinationHistory,
  scoreAntiCrowd,
  type AntiCrowdResult,
  type CombinationHistory,
  type ComboFeatures,
} from './deepAnalytics';
import type { Draw } from './types';

/** 내 번호 6개 하나로 만든 종합 진단. 희석(Anti-Crowd) · 역대 일치 이력 · 특성 수치를 함께 담는다. */
export interface MyNumberReport {
  /** 오름차순으로 정렬한 번호 6개 */
  numbers: number[];
  anti: AntiCrowdResult;
  features: ComboFeatures;
  history: CombinationHistory;
}

/**
 * 입력 번호를 검증한 뒤 세 가지 진단을 한 번에 만든다.
 * 최신 회차는 회차 번호가 가장 큰 추첨으로 잡는다(직전 회차 중복 판정에 쓴다).
 * 잘못된 입력이면 사용자에게 보여 줄 메시지로 Error 를 던진다.
 */
export function buildMyNumberReport(input: number[], draws: Draw[]): MyNumberReport {
  if (input.length !== PICK_COUNT || input.some((n) => !Number.isInteger(n) || n < 1 || n > NUM_MAX)) {
    throw new Error(`1~${NUM_MAX} 사이의 정수 ${PICK_COUNT}개를 입력하세요.`);
  }
  if (new Set(input).size !== PICK_COUNT) {
    throw new Error(`서로 다른 번호 ${PICK_COUNT}개를 입력하세요.`);
  }
  const latest = draws.reduce<Draw | null>((best, d) => (best === null || d.round > best.round ? d : best), null);
  return {
    numbers: [...input].sort((a, b) => a - b),
    anti: scoreAntiCrowd(input, latest ? latest.numbers : null),
    features: comboFeatures(input),
    history: inspectCombinationHistory(input, draws),
  };
}
