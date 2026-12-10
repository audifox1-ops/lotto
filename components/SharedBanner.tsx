'use client';

import { useEffect, useState } from 'react';
import { gameMetrics } from '@/lib/lotto/analytics';
import { gradeNumbers } from '@/lib/lotto/grading';
import { RANK_LABEL } from '@/lib/lotto/constants';
import { decodeSharePayload } from '@/lib/lotto/share';
import type { SharePayload } from '@/lib/lotto/types';
import { useData } from './DataProvider';
import { Badge, BallRow, Button, Card } from './ui';

/** ?r=...&m=...&g=... 로 열린 공유 링크의 추천 번호와 분석 요약을 상단에 보여준다. */
export function SharedBanner() {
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
          return (
            <div key={i} className="rounded-xl bg-white p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold">게임 {i + 1}</span>
                {grade && <Badge tone={grade.rank > 0 ? 'green' : 'slate'}>{RANK_LABEL[grade.rank]}</Badge>}
                <span className="text-xs text-slate-500">
                  합 {m.sum} · 홀{m.odd}:짝{m.even} · 저{m.low}:고{m.high} · AC {m.ac} · 연번 {m.consecutive}쌍
                </span>
              </div>
              <BallRow numbers={nums} size="sm" />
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
      </div>
    </Card>
  );
}
