import { computeAdaptiveProfile } from './lotto/adaptive';
import { buildFeedbackLogs, DEFAULT_LEARNING_SETTINGS } from './lotto/feedback';
import type { AdaptiveProfile, Draw, FeedbackLog, LearningSettings } from './lotto/types';
import type { LottoStore } from './storage';

export interface FeedbackSyncOutcome {
  logs: FeedbackLog[];
  profile: AdaptiveProfile;
  settings: LearningSettings;
  upserted: number;
  removed: number;
}

/**
 * 저장된 구매 내역과 현재 회차 데이터로 복기 기록과 보정 프로필을 다시 계산해 저장한다.
 * 회차 추가·동기화 직후 DataProvider 가 호출한다. 변경이 없으면 쓰기를 생략한다.
 */
export async function syncFeedbackLoop(store: LottoStore, draws: Draw[]): Promise<FeedbackSyncOutcome> {
  const [settings, tickets, existing] = await Promise.all([
    store.loadLearningSettings().catch(() => ({ ...DEFAULT_LEARNING_SETTINGS })),
    store.listTickets(),
    store.listFeedbackLogs(),
  ]);

  const result = buildFeedbackLogs(draws, tickets, existing, { minRound: settings.resetAfterRound });
  if (result.upserts.length > 0 || result.removedRounds.length > 0) {
    await store.saveFeedbackLogs(result.upserts, result.removedRounds);
  }

  const profile = computeAdaptiveProfile(result.logs, {
    learningStrength: settings.learningStrength,
  });
  return {
    logs: result.logs,
    profile,
    settings,
    upserted: result.upserts.length,
    removed: result.removedRounds.length,
  };
}

/**
 * 학습 초기화: 현재까지의 복기 기록을 모두 지우고, 최신 회차 이하의 구매 내역은 학습에서 제외한다.
 * 구매 내역 자체는 지우지 않는다.
 */
export async function resetFeedbackLoop(store: LottoStore, latestRound: number): Promise<void> {
  const existing = await store.listFeedbackLogs();
  await store.saveFeedbackLogs([], existing.map((l) => l.round));
  const current = await store.loadLearningSettings();
  await store.saveLearningSettings({ ...current, resetAfterRound: latestRound });
}
