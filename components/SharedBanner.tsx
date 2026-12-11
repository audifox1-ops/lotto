'use client';

import { useEffect, useMemo, useState } from 'react';
import { gameMetrics } from '@/lib/lotto/analytics';
import { gradeNumbers } from '@/lib/lotto/grading';
import { RANK_LABEL } from '@/lib/lotto/constants';
import { parseGamesText } from '@/lib/lotto/feedback';
import { scoreAntiCrowd, type AntiCrowdResult } from '@/lib/lotto/deepAnalytics';
import { decodeSharePayload } from '@/lib/lotto/share';
import type { Draw, SharePayload } from '@/lib/lotto/types';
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

/** 점수 근거 목록 (접이식). 감점 이유가 없으면 긍정 문구 한 줄만 보인다. */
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

/** 공유 링크로 열린 추천 번호를 보여 주고, 신규 방문자가 앱의 핵심 기능을 바로 써 보도록 연결한다. */
export function SharedBanner({ onUseRecommender }: { onUseRecommender?: (numbers: number[]) => void }) {
  const { drawsByRound } = useData();
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [checked, setChecked] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagText, setDiagText] = useState('');

  useEffect(() => {
    setPayload(decodeSharePayload(window.location.search));
    setChecked(true);
  }, []);

  /* 희소 점수는 공유된 회차 직전 회차 당첨번호를 "최근 패턴"으로 본다. */
  const previousDraw: Draw | undefined = payload ? drawsByRound.get(payload.round - 1) : undefined;

  const diagnosis = useMemo(() => {
    if (!diagOpen) return null;
    const parsed = parseGamesText(diagText);
    return {
      rows: parsed.games.map((nums) => ({ nums, result: scoreAntiCrowd(nums, previousDraw ?? null), metrics: gameMetrics(nums) })),
      errors: parsed.errors,
    };
  }, [diagOpen, diagText, previousDraw]);

  if (!checked || !payload || dismissed) return null;

  const target = drawsByRound.get(payload.round);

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
          const rarity = scoreAntiCrowd(nums, previousDraw ?? null);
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
          <Button onClick={() => setDiagOpen((v) => !v)} aria-expanded={diagOpen}>
            내 번호도 희소 점수 진단해보기
          </Button>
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

        {diagOpen && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
            <label className="block text-sm font-semibold text-slate-700" htmlFor="rarity-diagnosis-input">
              진단할 번호 (한 줄에 한 게임, 번호는 공백이나 쉼표로 구분)
            </label>
            <textarea
              id="rarity-diagnosis-input"
              value={diagText}
              onChange={(e) => setDiagText(e.target.value)}
              rows={3}
              placeholder="예) 3 14 22 31 38 45"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {diagnosis && diagnosis.errors.length > 0 && (
              <ul className="space-y-1 text-xs text-rose-700">
                {diagnosis.errors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            )}
            {diagnosis &&
              diagnosis.rows.map((row, i) => (
                <div key={i} className="space-y-2 rounded-lg bg-slate-50 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold">진단 {i + 1}</span>
                    <RarityBadge result={row.result} />
                    <Badge tone="slate">AC {row.metrics.ac}</Badge>
                  </div>
                  <BallRow numbers={row.nums} size="sm" />
                  <RarityReasons result={row.result} />
                </div>
              ))}
            <p className="text-[11px] text-slate-500">
              희소 점수는 대중이 자주 고르는 패턴을 감점한 참고 지표입니다. 당첨 확률과는 무관합니다.
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}
