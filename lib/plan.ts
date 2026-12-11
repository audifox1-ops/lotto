/**
 * 요금제(Free / Pro) 기능 권한의 단일 진입점.
 *
 * 결제를 붙일 때는 PLAN_POLICIES 의 구성과 getActivePlanStatus 의 사용자 등급 결정부만 바꾸면 된다.
 * 컴포넌트는 기능 이름으로 canAccessFeature 를 호출하고, 금액 상한은 policy 에서 읽는다.
 *
 * 베타 모드(NEXT_PUBLIC_APP_PLAN_MODE 미설정 또는 'beta')에서는 모든 사용자에게 Pro 권한을 연다.
 * 'live' 모드에서는 결제 전까지 사용자 등급을 free 로 본다.
 */

export type PlanTier = 'free' | 'pro';

export type PlanMode = 'beta' | 'live';

/** 잠금 대상이 되는 확장 기능. 기본 통계와 단일 영수증 등록은 항상 열려 있다. */
export type FeatureKey =
  | 'multi_slip_budget'
  | 'adaptive_feedback'
  | 'deep_analytics'
  | 'receipt_batch_split'
  | 'store_marking_mode';

export const ALL_FEATURES: readonly FeatureKey[] = [
  'multi_slip_budget',
  'adaptive_feedback',
  'deep_analytics',
  'receipt_batch_split',
  'store_marking_mode',
];

export interface PlanPolicy {
  tier: PlanTier;
  label: string;
  /** 한 번에 구매·생성할 수 있는 최대 금액 (원) */
  maxBudgetKrw: number;
  /** 한 번에 생성할 수 있는 최대 용지 장 수 (1장 = 5게임 = 5,000원) */
  maxSlips: number;
  features: readonly FeatureKey[];
}

export const PLAN_POLICIES: Record<PlanTier, PlanPolicy> = {
  free: {
    tier: 'free',
    label: '무료',
    maxBudgetKrw: 5000,
    maxSlips: 1,
    features: [],
  },
  pro: {
    tier: 'pro',
    label: 'Pro',
    maxBudgetKrw: 50000,
    maxSlips: 10,
    features: ALL_FEATURES,
  },
};

/** 환경 변수 값을 모드로 바꾼다. 값이 없거나 알 수 없으면 베타로 본다. */
export function resolvePlanMode(raw: string | undefined): PlanMode {
  return raw === 'live' ? 'live' : 'beta';
}

export interface ActivePlanStatus {
  mode: PlanMode;
  /** 현재 화면에 적용되는 등급 (베타에서는 모두 pro) */
  tier: PlanTier;
  policy: PlanPolicy;
  /** 베타 기간 동안 Pro 기능을 무료로 여는 중인지 */
  isBetaFreeOpen: boolean;
}

/**
 * 현재 적용되는 요금제 상태.
 * - beta: 모든 사용자에게 pro 권한을 열고 isBetaFreeOpen 을 true 로 돌려준다.
 * - live: 결제로 확인된 등급(userTier, 기본 free)을 적용한다.
 */
export function getActivePlanStatus(options: { mode?: string; userTier?: PlanTier } = {}): ActivePlanStatus {
  const mode = resolvePlanMode(options.mode ?? process.env.NEXT_PUBLIC_APP_PLAN_MODE);
  if (mode === 'beta') {
    return { mode, tier: 'pro', policy: PLAN_POLICIES.pro, isBetaFreeOpen: true };
  }
  const tier = options.userTier ?? 'free';
  return { mode, tier, policy: PLAN_POLICIES[tier], isBetaFreeOpen: false };
}

/** 등급이 해당 기능을 쓸 수 있는지. */
export function canAccessFeature(feature: FeatureKey, tier: PlanTier): boolean {
  return PLAN_POLICIES[tier].features.includes(feature);
}
