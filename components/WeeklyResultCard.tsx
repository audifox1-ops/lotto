'use client';

import { useMemo, useState } from 'react';
import { RANK_LABEL } from '@/lib/lotto/constants';
import { renderWeeklyResultCard, sharePngOrDownload, shareTextOrCopy } from '@/lib/lotto/share';
import { buildWeeklyResultSummary, formatWeeklyResultText } from '@/lib/lotto/weekly';
import { useData } from './DataProvider';
import { Badge, Button, Card, copyText, GradedBallRow, Stat } from './ui';

const won = (krw: number) => `${Math.round(krw).toLocaleString('ko-KR')}원`;
const signedWon = (krw: number) => `${krw >= 0 ? '+' : '−'}${Math.abs(Math.round(krw)).toLocaleString('ko-KR')}원`;

/**
 * 추첨이 끝난 회차의 주간 당첨 결과 요약 카드. 구매 복기 탭 상단에 놓인다.
 * PNG 공유(모바일은 OS 공유 시트)와 텍스트 복사를 제공한다.
 */
export function WeeklyResultCard() {
  const { tickets, drawsByRound } = useData();
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const roundOptions = useMemo(
    () =>
      [...new Set(tickets.map((t) => t.round))]
        .filter((r) => drawsByRound.has(r))
        .sort((a, b) => b - a),
    [tickets, drawsByRound],
  );

  const round = picked !== null && roundOptions.includes(picked) ? picked : (roundOptions[0] ?? null);
  const draw = round !== null ? drawsByRound.get(round) : undefined;
  const summary = useMemo(() => (draw ? buildWeeklyResultSummary(tickets, draw) : null), [tickets, draw]);

  if (!summary || round === null) {
    return (
      <Card title="주간 당첨 결과 요약 카드">
        <p className="text-sm text-slate-600">
          추첨이 끝난 회차에 구매 기록이 생기면 여기에 결과 카드가 나타납니다. 토요일 추첨 후 데이터 관리에서 최신 회차를 동기화해 주세요.
        </p>
      </Card>
    );
  }

  async function onSharePng() {
    if (!summary) return;
    setBusy(true);
    setNotice(null);
    try {
      const blob = await renderWeeklyResultCard(summary);
      const result = await sharePngOrDownload(blob, `lotto-${summary.round}-weekly.png`, `${summary.round}회 주간 당첨 결과`);
      if (result === 'downloaded') setNotice('이 기기에서는 카드 공유를 지원하지 않아 PNG 파일로 저장했습니다. 저장된 이미지를 메신저에 첨부해 주세요.');
    } catch {
      setNotice('결과 카드를 만들지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  async function onCopyText() {
    if (!summary) return;
    const text = formatWeeklyResultText(summary);
    const ok = await copyText(text);
    setNotice(ok ? '결과 텍스트를 복사했습니다. 카카오톡이나 메모장에 붙여 넣으세요.' : '복사하지 못했습니다. 브라우저 권한을 확인해 주세요.');
  }

  async function onShareText() {
    if (!summary) return;
    const result = await shareTextOrCopy(formatWeeklyResultText(summary), `${summary.round}회 주간 당첨 결과`);
    if (result === 'copied') setNotice('공유 기능이 없어 결과 텍스트를 복사했습니다.');
  }

  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          {summary.round}회 주간 당첨 결과 요약
          <Badge tone="green">추첨 완료</Badge>
        </span>
      }
      action={
        roundOptions.length > 1 ? (
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
            회차
            <select
              value={round}
              onChange={(e) => setPicked(Number(e.target.value))}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 text-base"
            >
              {roundOptions.map((r) => (
                <option key={r} value={r}>
                  {r}회
                </option>
              ))}
            </select>
          </label>
        ) : null
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="구매 영수증" value={`${summary.receiptCount}장`} hint={`${summary.gameCount}게임`} />
          <Stat label="총 구매 금액" value={won(summary.totalCost)} />
          <Stat label="총 당첨금" value={won(summary.totalPrize)} />
          <Stat
            label="이번 회차 순손익"
            value={<span className={summary.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}>{signedWon(summary.netProfit)}</span>}
            hint={`회수율 ${summary.roiPercent.toFixed(1)}%`}
          />
        </div>

        <div className="grid grid-cols-3 gap-2 text-center text-sm sm:grid-cols-6">
          {[1, 2, 3, 4, 5].map((r) => (
            <div key={r} className="rounded-lg bg-slate-50 p-2">
              <p className="text-xs text-slate-500">{RANK_LABEL[r]}</p>
              <p className="font-bold tabular-nums">{summary.rankCounts[r]}</p>
            </div>
          ))}
          <div className="rounded-lg bg-slate-50 p-2">
            <p className="text-xs text-slate-500">낙첨</p>
            <p className="font-bold tabular-nums">{summary.rankCounts[0]}</p>
          </div>
        </div>

        {summary.best ? (
          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-sm font-bold text-amber-900">
              베스트 게임 · {summary.best.matches}개 일치
              {summary.best.bonusHit ? ' + 보너스' : ''} · {RANK_LABEL[summary.best.rank]}
            </p>
            <GradedBallRow numbers={summary.best.numbers} draw={draw} size="sm" />
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={onSharePng} disabled={busy}>
            {busy ? '카드 만드는 중…' : '결과 카드 공유 / PNG 저장'}
          </Button>
          <Button onClick={onCopyText}>결과 텍스트 복사</Button>
          <Button onClick={onShareText}>텍스트 공유</Button>
        </div>
        {notice && (
          <p role="status" className="text-sm text-slate-700">
            {notice}
          </p>
        )}
      </div>
    </Card>
  );
}
