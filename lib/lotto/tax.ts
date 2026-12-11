/**
 * 복권 당첨금 세후 실수령액 계산 (단순 모델).
 *
 * - 당첨금 200만 원 이하: 비과세.
 * - 200만 원 초과: 과세표준 = 당첨금 − 구입 금액(기본 1,000원).
 *   과세표준 3억 원 이하분 22%, 3억 원 초과분 33% (누진 구간).
 * - 세액은 원 단위 미만을 버린다.
 *
 * 실제 원천징수는 발행 기관과 세법 개정에 따라 달라질 수 있어 참고용 추정치다.
 */

export const TAX_FREE_LIMIT_KRW = 2_000_000;
export const TAX_BRACKET_KRW = 300_000_000;
export const TAX_RATE_LOW_PERCENT = 22;
export const TAX_RATE_HIGH_PERCENT = 33;

export interface NetPayout {
  gross: number;
  /** 과세표준. 비과세면 0 */
  taxBase: number;
  tax: number;
  net: number;
  /** 세액 ÷ 당첨금 (0~1). 당첨금이 0이면 0 */
  effectiveTaxRate: number;
  taxable: boolean;
}

/** 당첨금(원)에서 세금과 세후 실수령액을 계산한다. 음수나 NaN 입력은 0원으로 본다. */
export function calculateLotteryNetPayout(grossAmountKrw: number, ticketCostKrw = 1000): NetPayout {
  const gross = Number.isFinite(grossAmountKrw) && grossAmountKrw > 0 ? Math.floor(grossAmountKrw) : 0;
  if (gross <= TAX_FREE_LIMIT_KRW) {
    return { gross, taxBase: 0, tax: 0, net: gross, effectiveTaxRate: 0, taxable: false };
  }
  const taxBase = Math.max(0, gross - Math.max(0, ticketCostKrw));
  const low = Math.min(taxBase, TAX_BRACKET_KRW);
  const high = Math.max(0, taxBase - TAX_BRACKET_KRW);
  // 정수 연산으로 부동소수점 오차를 없애고 원 단위 미만을 버린다.
  const tax = Math.floor((low * TAX_RATE_LOW_PERCENT + high * TAX_RATE_HIGH_PERCENT) / 100);
  return {
    gross,
    taxBase,
    tax,
    net: gross - tax,
    effectiveTaxRate: gross > 0 ? tax / gross : 0,
    taxable: true,
  };
}
