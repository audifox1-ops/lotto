'use client';

import { useEffect, useState } from 'react';
import { gameMetrics } from '@/lib/lotto/analytics';
import { gradeNumbers } from '@/lib/lotto/grading';
import { RANK_LABEL } from '@/lib/lotto/constants';
import { scoreAntiCrowd, type AntiCrowdResult } from '@/lib/lotto/deepAnalytics';
import { decodeSharePayload } from '@/lib/lotto/share';
import type { SharePayload } from '@/lib/lotto/types';
import { useData } from './DataProvider';
import { Badge, BallRow, Button, Card } from './ui';

const GRADE_TONE: Record<AntiCrowdResult['grade'], 'green' | 'blue' | 'amber'> = {
  '희소 우수': 'green',
  보통: 'blue',
  '희석 주의': 'amber',
};

/** 희소 점수 등급 배지. 점수가 높을수록 군중과 겹칠 가능성이 낮다. */
function RarityBadge({ result }: { result: AntiCrowdResult }) {
  return (
    <Badge tone={GRADE_TONE[result.grade]}>
      <span title={`${result.grade} · 높을수록 많은 사람과 겹칠 가능성이 낮습니다`}>희소 {result.score}점</span>
    </Badge>
  );
}

/** 점수 근거 목록 (접이식). */
function RarityReasons({ result }: { result: AntiCrowdResult }) {
  return (
    <details className="text-xs text-slate-600">
      <summary className="cursor-pointer">희소 점수 근거 보기 ({result.grade})</summary>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {result.reasons.map((r, i) => (
          <li key={i}>{r}</li>
        ))}
      </ul>
    </details>
  );
}

/**
 * 공유 링크로 열린 추천 번호를 보여 주고, 신규 방문자가 앱의 핵심 기능을 바로 써 보도록 연결한다.
 * - onDiagnose: 통계 탭의 당첨금 희석 진단 영역으로 이동
 * - onUseRecommender: 첫 번째 게임의 번호 5개를 추천 화면의 고정수로 채움
 */
export function SharedBanner({
  onDiagnose,
  onUseRecommender,
}: {
  onDiagnose?: () => void;
  onUseRecommender?: (numbers: number[]) => void;
}) {
  const { drawsByRound } = useData();
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [checked, setChecked] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setPayload(decodeSharePayload(window.location.search));
    setChecked(true);
  }, []);

  if (!checked || !payload || dismissed) return null;

  const target = drawsByRound.get(payload.round);
  /* 희소 점수는 공유된 회차 직전 회차 당첨번호를 "최근 패턴"으로 본다. */
  const previousDraw = drawsByRound.get(payload.round - 1) ?? null;

  return (
    <Card
      className="border-emerald-300 bg-emerald-50"
      title={`🔗 공유받은 추천 번호 · ${payload.round}회`}
      action={<Button onClick={() => setDismissed(true)}>닫기</Button>}
    >
      <div className="space-y-3">
        {payload.games.map((nums, i) => {
          const m = gameMetrics(nums);
          const grade = target ? gradeNumbers(nums, target) : null;
          const rarity = scoreAntiCrowd(nums, previousDraw);
          return (
            <div key={i} className="rounded-xl bg-white p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold">게임 {i + 1}</span>
                {grade && <Badge tone={grade.rank > 0 ? 'green' : 'slate'}>{RANK_LABEL[grade.rank]}</Badge>}
                <RarityBadge result={rarity} />
                <Badge tone="slate">AC {m.ac}</Badge>
                <span className="text-xs text-slate-500">
                  합 {m.sum} · 홀{m.odd}:짝{m.even} · 저{m.low}:고{m.high} · 연번 {m.consecutive}쌍
                </span>
              </div>
              <BallRow numbers={nums} size="sm" />
              <div className="mt-2">
                <RarityReasons result={rarity} />
              </div>
            </div>
          );
        })}
        {target ? (
          <p className="text-xs text-slate-600">
            {payload.round}회 당첨번호: {target.numbers.map((n) => String(n).padStart(2, '0')).join(', ')} / 보너스{' '}
            {String(target.bonus).padStart(2, '0')}
          </p>
        ) : (
          <p className="text-xs text-slate-600">{payload.round}회차 추첨 결과가 아직 없습니다.</p>
        )}
        <p className="text-xs text-slate-400">모드 {payload.mode} · 통계 참고용이며 당첨을 보장하지 않습니다.</p>

        <div className="flex flex-wrap gap-2 border-t border-emerald-200 pt-3">
          {onDiagnose && <Button onClick={onDiagnose}>내 번호도 희소 점수 진단해보기</Button>}
          {onUseRecommender && (
            <Button
              variant="primary"
              onClick={() => onUseRecommender(payload.games[0])}
              title="첫 번째 게임의 번호 5개를 추천 화면의 고정수로 채웁니다"
            >
              이 조합으로 자율 추천 받기
            </Button>
          )}
        </div>
        {onUseRecommender && (
          <p className="text-xs text-slate-500">
            &quot;이 조합으로 추천&quot;은 첫 번째 게임의 번호 5개를 고정수로 채우고 나머지를 추천합니다 (수동 설정으로 전환).
          </p>
        )}
      </div>
    </Card>
  );
}
