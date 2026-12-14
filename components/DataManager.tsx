'use client';

import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { drawsToCsv, drawsToXlsxBlob, textBlob } from '@/lib/lotto/export';
import { AWAITING_RESULT_MESSAGE, formatKst, isAwaitingDrawResult, nextDrawAt, syncErrorGuidance } from '@/lib/lotto/drawTiming';
import { gradePicks } from '@/lib/lotto/grading';
import { RANK_LABEL } from '@/lib/lotto/constants';
import { makeDraw, parseLottoFile, validateManualDraw } from '@/lib/lotto/parser';
import { naverResultToDraw, parseNaverLottoText } from '@/lib/lotto/naverPasteParser';
import { buildBackupJson, parseBackupJson, type BackupData } from '@/lib/backup';
import { loadPresets } from '@/lib/lotto/presets';
import { readMonthlyBudget } from '@/lib/lotto/ledger';
import { fetchNewDraws } from '@/lib/sync';
import type { Draw } from '@/lib/lotto/types';
import { errorMessage, useData } from './DataProvider';
import { ConfirmDialog } from './ConfirmDialog';
import { Badge, BallRow, Button, Card, ErrorText, GradedBallRow, SectionHeader, Stat, downloadBlob, useToast } from './ui';

const INPUT = 'rounded-lg border border-slate-300 px-2 py-1.5 text-sm';

function ManualDrawForm({ onSaved }: { onSaved: (msg: string) => void }) {
  const { latestRound, drawsByRound, applyDraws } = useData();
  const [round, setRound] = useState(latestRound + 1);
  const [date, setDate] = useState('');
  const [nums, setNums] = useState<string[]>(['', '', '', '', '', '']);
  const [bonus, setBonus] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** 1등 배출 방식 당첨자 수 (선택). 비워 두면 기존 값을 그대로 둔다. */
  const [winType, setWinType] = useState({ auto: '', manual: '', semi: '' });

  async function onSubmit() {
    const numbers = nums.map((s) => Number(s));
    const bonusNum = Number(bonus);
    const problems = validateManualDraw(round, numbers, bonusNum);
    const winTypeValues = [winType.auto, winType.manual, winType.semi].filter((v) => v.trim() !== '');
    if (winTypeValues.some((v) => !/^\d+$/.test(v.trim()))) {
      problems.push('배출 방식 당첨자 수는 0 이상의 정수여야 합니다.');
    }
    setErrors(problems);
    if (problems.length > 0) return;
    const pick = (text: string, existingValue: number | null | undefined) =>
      text.trim() === '' ? existingValue : Number(text.trim());

    // 같은 회차가 이미 있으면 당첨금·판매금 정보는 유지하고 번호만 바꾼다.
    const existing: Draw | undefined = drawsByRound.get(round);
    const draw = makeDraw({
      round,
      date: date || existing?.date || null,
      numbers,
      bonus: bonusNum,
      winAmounts: existing?.winAmounts,
      winners: existing?.winners,
      totalSales: existing?.totalSales ?? null,
      autoWinners: pick(winType.auto, existing?.autoWinners),
      manualWinners: pick(winType.manual, existing?.manualWinners),
      semiAutoWinners: pick(winType.semi, existing?.semiAutoWinners),
    });
    setBusy(true);
    try {
      const r = await applyDraws([draw]);
      onSaved(`${round}회 저장 완료 (신규 ${r.added}, 수정 ${r.updated})`);
      setNums(['', '', '', '', '', '']);
      setBonus('');
      setWinType({ auto: '', manual: '', semi: '' });
      setRound(round + 1);
    } catch (e) {
      setErrors([errorMessage(e)]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-xs text-slate-600">
          회차
          <input type="number" inputMode="numeric" className={`${INPUT} w-24`} value={round} onChange={(e) => setRound(Number(e.target.value))} />
        </label>
        <label className="flex flex-col text-xs text-slate-600">
          추첨일 (선택)
          <input type="date" className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        {nums.map((v, i) => (
          <label key={i} className="flex flex-col text-xs text-slate-600">
            번호 {i + 1}
            <input
              type="number" inputMode="numeric"
              min={1}
              max={45}
              className={`${INPUT} w-16`}
              value={v}
              onChange={(e) => setNums((arr) => arr.map((x, j) => (j === i ? e.target.value : x)))}
            />
          </label>
        ))}
        <label className="flex flex-col text-xs text-slate-600">
          보너스
          <input type="number" inputMode="numeric" min={1} max={45} className={`${INPUT} w-16`} value={bonus} onChange={(e) => setBonus(e.target.value)} />
        </label>
        <label className="flex flex-col text-xs text-slate-600">
          1등 자동 (선택)
          <input
            type="number"
            min={0}
            className={`${INPUT} w-24`}
            value={winType.auto}
            onChange={(e) => setWinType((w) => ({ ...w, auto: e.target.value }))}
          />
        </label>
        <label className="flex flex-col text-xs text-slate-600">
          1등 수동 (선택)
          <input
            type="number" inputMode="numeric"
            min={0}
            className={`${INPUT} w-24`}
            value={winType.manual}
            onChange={(e) => setWinType((w) => ({ ...w, manual: e.target.value }))}
          />
        </label>
        <label className="flex flex-col text-xs text-slate-600">
          1등 반자동 (선택)
          <input
            type="number" inputMode="numeric"
            min={0}
            className={`${INPUT} w-24`}
            value={winType.semi}
            onChange={(e) => setWinType((w) => ({ ...w, semi: e.target.value }))}
          />
        </label>
      </div>
      <Button variant="primary" onClick={onSubmit} disabled={busy}>
        {busy ? '저장 중…' : '회차 저장'}
      </Button>
      {errors.map((e) => (
        <ErrorText key={e}>{e}</ErrorText>
      ))}
    </div>
  );
}

function PickBoard() {
  const { picks, drawsByRound, store, refreshPicks } = useData();
  const { rows, summary } = useMemo(() => gradePicks(picks, drawsByRound), [picks, drawsByRound]);
  const [error, setError] = useState<string | null>(null);
  /** 삭제 확인을 기다리는 보관 항목 id */
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function onDelete() {
    if (!store || deleteId === null) return;
    setDeleting(true);
    try {
      await store.deletePick(deleteId);
      await refreshPicks();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setDeleting(false);
      setDeleteId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="채점된 게임 수" value={summary.games.toLocaleString('ko-KR')} hint="대상 회차 추첨 결과가 있는 게임" />
        <Stat
          label="채점된 게임 구매 비용"
          value={`${summary.cost.toLocaleString('ko-KR')}원`}
          hint="보관함에서 추첨 결과가 나온 게임만 합산합니다"
        />
        <Stat label="가상 당첨금 합계" value={`${summary.prize.toLocaleString('ko-KR')}원`} />
        <Stat
          label="가상 수익률 (ROI)"
          value={summary.games === 0 ? '추첨 대기' : `${summary.roiPercent.toFixed(1)}%`}
          hint={
            summary.games === 0
              ? '추첨 결과가 나오면 계산됩니다'
              : '(당첨금 − 비용) ÷ 비용. 1인 당첨금 기준 가상 계산 · 보관함 기준'
          }
        />
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {summary.rankCounts.map((c, rank) => (
            <Badge key={rank} tone={rank === 0 ? 'slate' : 'green'}>
              {RANK_LABEL[rank] ?? `${rank}등`} {c}게임
            </Badge>
          ))}
      </div>

      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">
          보관함이 비어 있습니다. “전략적 번호 추천기”에서 결과를 보관함에 저장할 수 있습니다. 보관함은 추천 결과를 모아 두는 곳이고, 구매 내역(구매 복기 & 학습 탭)과는 별도로 저장됩니다.
        </p>
      ) : (
        <>
        <p className="mb-1 text-xs text-slate-500 md:hidden">← 표를 좌우로 밀어 전체 내용을 확인하세요</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-2 pr-3">대상 회차</th>
                <th className="py-2 pr-3">모드</th>
                <th className="py-2 pr-3">번호</th>
                <th className="py-2 pr-3">결과</th>
                <th className="py-2 pr-3">당첨금</th>
                <th className="py-2 pr-3">저장일</th>
                <th className="py-2 pr-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.pick.id} className="border-b border-slate-100">
                  <td className="py-2 pr-3 font-semibold">{r.pick.targetRound}회</td>
                  <td className="py-2 pr-3">{r.pick.mode}</td>
                  <td className="py-2 pr-3">
                    <GradedBallRow
                      numbers={r.pick.numbers}
                      draw={r.status === 'graded' ? drawsByRound.get(r.pick.targetRound) : undefined}
                      size="sm"
                      nowrap
                    />
                  </td>
                  <td className="py-2 pr-3">
                    {r.status === 'pending' ? (
                      <Badge tone="amber">추첨 전</Badge>
                    ) : (
                      <span className="text-xs">
                        {RANK_LABEL[r.grade!.rank] ?? '낙첨'} · {r.grade!.matches}개 일치
                        {r.grade!.bonusHit ? ' + 보너스' : ''}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3">{r.status === 'graded' ? `${r.prize.toLocaleString('ko-KR')}원` : '-'}</td>
                  <td className="py-2 pr-3 text-xs text-slate-500">{new Date(r.pick.createdAt).toLocaleDateString('ko-KR')}</td>
                  <td className="py-2 pr-3">
                    <Button variant="danger" onClick={() => setDeleteId(r.pick.id)}>
                      삭제
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}

      <ConfirmDialog
        open={deleteId !== null}
        title="보관 항목을 삭제할까요?"
        description="삭제하면 되돌릴 수 없습니다. 채점 대시보드의 합계에서도 빠집니다."
        confirmLabel={deleting ? '삭제 중…' : '삭제'}
        busy={deleting}
        onConfirm={onDelete}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}

/** 베타 테스터가 브라우저 데이터를 잃거나 기기를 옮길 때를 위한 전체 백업·복원 */
function BackupCard() {
  const { draws, tickets, feedbackLogs, picks, learningSettings, restoreBackup } = useData();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 파일을 고르면 바로 반영하지 않고, 내용을 보여 주며 확인을 받은 뒤 병합한다. */
  const [pending, setPending] = useState<{ data: BackupData; summary: string } | null>(null);

  function onDownload() {
    if (!learningSettings) return;
    const now = new Date();
    const presets = loadPresets();
    // 예산을 한 번도 저장하지 않았으면(undefined) 필드를 빼서, 복원 시 기기의 기본값을 건드리지 않는다.
    const budget = readMonthlyBudget();
    const json = buildBackupJson(
      {
        draws,
        purchase_tickets: tickets,
        feedback_logs: feedbackLogs,
        saved_picks: picks,
        learning_settings: learningSettings,
        number_presets: presets,
        monthly_budget: budget,
      },
      now.toISOString(),
    );
    downloadBlob(new Blob([json], { type: 'application/json' }), `lotto-backup-${now.toISOString().slice(0, 10)}.json`);
    setError(null);
    setMsg(
      `백업 파일을 만들었습니다. 회차 ${draws.length}개, 구매 내역 ${tickets.length}개, 보관함 ${picks.length}개, 번호 프리셋 ${presets.length}개를 담았습니다.`,
    );
  }

  async function onRestore(file: File) {
    setMsg(null);
    setError(null);
    try {
      const parsed = parseBackupJson(await file.text());
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      const b = parsed.value;
      const presetPart = b.number_presets !== undefined ? `, 번호 프리셋 ${b.number_presets.length}개` : '';
      const budgetPart = b.monthly_budget !== undefined ? ', 월간 예산 상한' : '';
      const summary = `회차 ${b.draws.length}개, 구매 내역 ${b.purchase_tickets.length}개, 보관함 ${b.saved_picks.length}개, 복기 기록 ${b.feedback_logs.length}개${presetPart}${budgetPart}`;
      setPending({ data: b, summary });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function onConfirmRestore() {
    if (!pending) return;
    const b = pending.data;
    setBusy(true);
    try {
      const r = await restoreBackup(b);
      const presetResult = b.number_presets !== undefined ? ` 번호 프리셋 ${r.presetsAdded}개 추가.` : '';
      const budgetResult = r.monthlyBudgetRestored
        ? ' 월간 예산 상한을 백업 값으로 바꿨습니다.'
        : ' 백업에 예산 정보가 없어 현재 예산 설정은 그대로 둡니다.';
      setMsg(
        `복원 완료: 회차 ${r.draws}개 반영, 구매 내역 ${r.tickets}개 추가 (중복 ${r.skippedTickets}개 제외), 보관함 ${r.picks}개 추가 (중복 ${r.skippedPicks}개 제외).${presetResult}${budgetResult}`,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setPending(null);
    }
  }

  return (
    <Card title="내 전체 데이터 백업 · 복원 (JSON)">
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          회차 데이터, 구매 내역, 복기 기록, 보관함, 학습 설정, 번호 프리셋, 월간 예산 상한을 한 파일로 저장합니다. 브라우저 캐시를 지우거나 다른 기기로 옮길 때 이 파일로 되살릴 수 있습니다.
          복원하면 기존 데이터에 병합하며, 같은 항목은 두 번 저장되지 않습니다.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={onDownload} disabled={!learningSettings || busy}>
            내 전체 데이터 백업 받기
          </Button>
          <label
            className={`inline-flex cursor-pointer items-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 ${
              busy ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            {busy ? '처리 중…' : '백업 파일로 복원하기'}
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void onRestore(f);
              }}
            />
          </label>
        </div>
        {msg && <p className="text-sm font-semibold text-emerald-700">{msg}</p>}
        {error && <ErrorText>{error}</ErrorText>}
      </div>

      <ConfirmDialog
        open={pending !== null}
        title="백업 파일을 현재 데이터에 병합할까요?"
        description={
          pending && (
            <>
              <span className="block">{pending.summary}</span>
              <span className="block">
                같은 회차 번호는 백업 값으로 바뀌고, 이미 있는 구매·보관 항목은 한 번만 남습니다. 병합한 내용은 되돌릴 수
                없으니, 필요하면 먼저 지금 데이터를 백업 받아 두세요.
              </span>
            </>
          )
        }
        confirmLabel={busy ? '복원 중…' : '병합하기'}
        tone="primary"
        busy={busy}
        onConfirm={onConfirmRestore}
        onCancel={() => setPending(null)}
      />
    </Card>
  );
}

function formatPrize(count: number | null, amount: number | null): string {
  if (amount === null) return '당첨금 정보 없음';
  const games = count === null ? '' : `${count.toLocaleString('ko-KR')}게임 · `;
  return `${games}1게임당 ${amount.toLocaleString('ko-KR')}원`;
}

/** 네이버 검색 결과를 붙여넣어 한 회차를 빠르게 등록한다. 동행복권 서버가 막혔을 때의 대체 경로. */
function NaverPasteCard() {
  const { drawsByRound, applyDraws } = useData();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applyMsg, setApplyMsg] = useState<string | null>(null);

  const outcome = useMemo(() => (text.trim() === '' ? null : parseNaverLottoText(text)), [text]);
  const parsed = outcome?.ok ? outcome.value : null;
  const existing = parsed ? drawsByRound.get(parsed.round) : undefined;
  const differs =
    existing !== undefined &&
    parsed !== null &&
    (existing.bonus !== parsed.bonus || existing.numbers.join(',') !== parsed.numbers.join(','));

  async function onApply() {
    if (!parsed) return;
    setBusy(true);
    setApplyError(null);
    setApplyMsg(null);
    try {
      const draw = naverResultToDraw(parsed, existing);
      const r = await applyDraws([draw]);
      setApplyMsg(`${draw.round}회 반영 완료 (신규 ${r.added}, 수정 ${r.updated}). 구매 복기도 함께 갱신했습니다.`);
      setText('');
    } catch (e) {
      setApplyError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="네이버 검색 결과 붙여넣기 (3초 빠른 등록)">
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          네이버에서 “로또 회차”를 검색해 당첨번호와 당첨금액 내용을 통째로 복사해 아래에 붙여넣으세요. 동행복권 서버가 느리거나 막혔을 때 사용할 수 있습니다.
        </p>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          aria-label="네이버 검색 결과 텍스트"
          placeholder={'예) 1254회차 (2026.12.12.)\n당첨번호\n24\n33\n36\n39\n41\n43\n보너스\n23'}
          className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs"
        />
        {outcome && !outcome.ok && <ErrorText>{outcome.error}</ErrorText>}
        {parsed && (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
            <p className="font-semibold">
              {parsed.round}회 · 추첨일 {parsed.drawDate ?? '확인 안 됨'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <BallRow numbers={parsed.numbers} size="sm" />
              <span className="text-slate-500">+</span>
              <BallRow numbers={[parsed.bonus]} size="sm" />
            </div>
            <p>1등: {formatPrize(parsed.winners[0], parsed.winAmounts[0])}</p>
            <p>
              1등 배출 방식 — 자동 {parsed.autoWinners ?? '-'} · 수동 {parsed.manualWinners ?? '-'} · 반자동{' '}
              {parsed.semiAutoWinners ?? '-'}
            </p>
            {differs && <p className="font-semibold text-amber-800">저장된 {parsed.round}회 번호와 다릅니다. 반영하면 덮어씁니다.</p>}
            {parsed.missing.length > 0 && (
              <p className="text-xs text-slate-500">
                찾지 못한 항목: {parsed.missing.join(', ')}. 이 항목은 기존 저장값을 그대로 둡니다.
              </p>
            )}
          </div>
        )}
        <Button variant="primary" onClick={onApply} disabled={!parsed || busy}>
          {busy ? '반영 중…' : '이 회차 반영하기'}
        </Button>
        {applyMsg && <p className="text-sm font-semibold text-emerald-700">{applyMsg}</p>}
        {applyError && <ErrorText>{applyError}</ErrorText>}
      </div>
    </Card>
  );
}

const LAST_SYNC_KEY = 'lotto.v2.lastSyncAt';
/** 성공 여부와 관계없이 마지막으로 눌러 본 시각과 결과 (실패해도 시도 기록이 남도록) */
const LAST_ATTEMPT_KEY = 'lotto.v2.lastSyncAttempt';

export function DataManager() {
  const { draws, latestRound, report, store, applyDraws, picks } = useData();
  const [toast, notify] = useToast();
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncDetail, setSyncDetail] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [lastAttempt, setLastAttempt] = useState<{ at: Date; outcome: string } | null>(null);
  const [clock, setClock] = useState<Date | null>(null);
  const [fileMsg, setFileMsg] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  /* 마지막 확인 시각은 브라우저에 남겨 두고, 다음 추첨 시각은 화면이 뜬 뒤 계산한다 (서버와 시각이 어긋나지 않도록) */
  useEffect(() => {
    setClock(new Date());
    try {
      const saved = window.localStorage.getItem(LAST_SYNC_KEY);
      if (saved) setLastSyncAt(new Date(saved));
      const attempt = window.localStorage.getItem(LAST_ATTEMPT_KEY);
      if (attempt) {
        const parsed = JSON.parse(attempt) as { at: string; outcome: string };
        setLastAttempt({ at: new Date(parsed.at), outcome: parsed.outcome });
      }
    } catch {
      /* 저장소를 쓸 수 없으면 시각 표시만 생략 */
    }
  }, []);

  const latestDrawDate = useMemo(() => draws.find((d) => d.round === latestRound)?.date ?? null, [draws, latestRound]);

  function markSynced() {
    const now = new Date();
    setLastSyncAt(now);
    setClock(now);
    try {
      window.localStorage.setItem(LAST_SYNC_KEY, now.toISOString());
    } catch {
      /* 저장 실패는 무시 */
    }
  }

  function recordAttempt(at: Date, outcome: string) {
    setLastAttempt({ at, outcome });
    try {
      window.localStorage.setItem(LAST_ATTEMPT_KEY, JSON.stringify({ at: at.toISOString(), outcome }));
    } catch {
      /* 저장 실패는 무시 */
    }
  }

  async function onSync() {
    setSyncing(true);
    setSyncError(null);
    setSyncDetail(null);
    setSyncMsg(null);
    const attemptAt = new Date();
    let outcome = '확인 실패';
    try {
      const res = await fetchNewDraws(latestRound);
      if (res.draws.length > 0) {
        const r = await applyDraws(res.draws);
        setSyncMsg(`${res.draws.length}개 회차를 가져와 반영했습니다 (신규 ${r.added}, 수정 ${r.updated}).`);
        outcome = `${res.draws.length}개 회차 반영`;
      } else if (res.stopped === 'end') {
        if (isAwaitingDrawResult(attemptAt, latestDrawDate)) {
          setSyncError(AWAITING_RESULT_MESSAGE);
          outcome = '결과 미게시 (추첨 직후)';
        } else {
          setSyncMsg('이미 최신 회차입니다. 새로 추첨된 회차가 없습니다.');
          outcome = '새 회차 없음';
        }
      }
      if (res.stopped === 'error') {
        const guide = syncErrorGuidance({
          errorKind: res.errorKind,
          httpStatus: res.httpStatus,
          error: res.error,
          now: attemptAt,
          latestDrawDate,
        });
        setSyncError(guide.message);
        setSyncDetail(guide.detail);
        outcome = res.errorKind === 'server' ? `앱 서버 오류 (HTTP ${res.httpStatus ?? '?'})` : '동행복권 응답 실패';
      } else {
        markSynced();
      }
    } catch (e) {
      setSyncError('동기화 중 문제가 생겼습니다. 네트워크 연결을 확인한 뒤 다시 눌러 주세요.');
      setSyncDetail(errorMessage(e));
      outcome = '네트워크 오류';
    } finally {
      recordAttempt(attemptAt, outcome);
      setSyncing(false);
    }
  }

  async function handleFile(file: File) {
    setFileError(null);
    setFileMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseLottoFile(file.name, buf, {});
      const r = await applyDraws(parsed.draws);
      const dropped = Object.entries(parsed.report.dropped)
        .map(([reason, n]) => `${reason} ${n}행`)
        .join(', ');
      setFileMsg(
        `${file.name}: 원본 ${parsed.report.sourceRows}행 중 ${parsed.report.validRows}행 반영 (신규 ${r.added}, 수정 ${r.updated})` +
          (dropped ? ` · 제외: ${dropped}` : ''),
      );
    } catch (e) {
      setFileError(errorMessage(e));
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) void handleFile(file);
  }

  async function downloadDraws(kind: 'xlsx' | 'csv') {
    if (kind === 'xlsx') {
      downloadBlob(await drawsToXlsxBlob(draws), `lotto-draws-${latestRound}.xlsx`);
    } else {
      downloadBlob(textBlob(drawsToCsv(draws)), `lotto-draws-${latestRound}.csv`);
    }
  }

  function downloadPicks() {
    const blob = new Blob([JSON.stringify(picks, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `lotto-picks-${new Date().toISOString().slice(0, 10)}.json`);
  }

  async function onSeed() {
    if (!store) return;
    setSeeding(true);
    try {
      await store.upsertDraws(draws);
      notify(`${draws.length.toLocaleString('ko-KR')}개 회차를 Supabase에 업로드했습니다.`);
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      setSeeding(false);
    }
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="데이터 관리"
        description="토요일 추첨 후 최신 회차를 동기화하고, 필요하면 직접 입력하거나 백업합니다."
      />

      <NaverPasteCard />

      <Card title="데이터 현황">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="총 회차 수" value={draws.length.toLocaleString('ko-KR')} />
          <Stat label="최신 회차" value={`${latestRound}회`} />
          <Stat label="저장소" value={store?.info.label ?? '-'} />
          <Stat
            label="1등 배출 방식 수집"
            value={`${draws.filter((d) => d.autoWinners !== undefined && d.autoWinners !== null).length.toLocaleString('ko-KR')}회차`}
            hint="아직 수집되지 않은 회차는 집계에서 제외됩니다"
          />
          <Stat label="기본 데이터 원본 행" value={report ? report.sourceRows.toLocaleString('ko-KR') : '-'} hint={report?.source} />
        </div>
      </Card>

      <Card title="1. 최신 회차 동기화 (동행복권)">
        <div className="space-y-2">
          <p className="text-sm text-slate-600">
            {latestRound}회 다음 회차부터 추첨된 회차를 동행복권에서 가져옵니다. 서버에서 5초 시간 제한으로 조회합니다.
          </p>
          <Button variant="primary" onClick={onSync} disabled={syncing}>
            {syncing ? '동기화 중…' : '최신 회차 동기화'}
          </Button>
          <p className="text-xs text-slate-500">
            마지막 확인(성공): {lastSyncAt ? formatKst(lastSyncAt) : '아직 없음'}
            {clock && <> · 다음 추첨: {formatKst(nextDrawAt(clock))}</>}
          </p>
          <p className="text-xs text-slate-500">
            마지막 시도: {lastAttempt ? `${formatKst(lastAttempt.at)} · ${lastAttempt.outcome}` : '아직 없음'}
          </p>
          {syncMsg && <p className="text-sm font-semibold text-emerald-700">{syncMsg}</p>}
          {syncError && <ErrorText>{syncError}</ErrorText>}
          {syncError && syncDetail && <p className="break-words text-xs text-slate-400">상세: {syncDetail}</p>}
        </div>
      </Card>

      <Card title="2. 회차 직접 입력">
        <ManualDrawForm onSaved={(msg) => notify(msg)} />
      </Card>

      <Card title="3. 파일 업로드 (병합)">
        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center text-sm transition ${
            dragOver ? 'border-blue-500 bg-blue-50' : 'border-slate-300 bg-slate-50 hover:border-blue-400'
          }`}
        >
          파일을 여기로 끌어놓거나 클릭해서 선택하세요 (.csv, .tsv, .txt, .xlsx)
          <p className="mt-1 text-xs text-slate-500">같은 회차가 있으면 업로드한 값으로 덮어씁니다.</p>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.tsv,.txt,.xlsx,.xlsm"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
          />
        </div>
        {fileMsg && <p className="mt-2 text-sm font-semibold text-emerald-700">{fileMsg}</p>}
        {fileError && <div className="mt-2"><ErrorText>{fileError}</ErrorText></div>}
      </Card>

      <BackupCard />

      <Card title="백업 · 내보내기">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => downloadDraws('xlsx')}>회차 데이터 xlsx</Button>
          <Button onClick={() => downloadDraws('csv')}>회차 데이터 csv</Button>
          <Button onClick={downloadPicks}>보관함 JSON 백업</Button>
        </div>
        <div className="mt-3 border-t border-slate-200 pt-3">
          {store?.info.mode === 'supabase' ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={onSeed} disabled={seeding}>
                {seeding ? '업로드 중…' : '현재 데이터 전체를 Supabase에 업로드(시딩)'}
              </Button>
              <span className="text-xs text-slate-500">회차 번호를 기준으로 덮어쓰기(upsert)합니다.</span>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Supabase 환경 변수가 설정되지 않아 현재 브라우저에 저장 중입니다. 시딩은 Supabase 연동 시 표시됩니다.
            </p>
          )}
        </div>
      </Card>

      <Card title="4. 내 보관함 · 채점 대시보드">
        <PickBoard />
      </Card>

      {toast}
    </div>
  );
}
