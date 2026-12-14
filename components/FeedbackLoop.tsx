'use client';

import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell } from 'recharts';
import { sharesTo100 } from '@/lib/lotto/percent';
import { COST_PER_GAME, MODE_LABEL, RANK_LABEL, SLOT_LABELS } from '@/lib/lotto/constants';
import { gradeNumbers, prizeFor } from '@/lib/lotto/grading';
import { matchHint } from '@/lib/lotto/graded';
import {
  analyzeGame,
  coldSetBefore,
  FAILURE_TAG_LABEL,
  ZONE_LABELS,
  type GameDiagnosis,
} from '@/lib/lotto/postmortem';
import {
  MAX_GAMES_PER_TICKET,
  normalizeGames,
  parseGamesText,
  TICKET_SOURCE_LABEL,
  TICKET_SOURCES,
} from '@/lib/lotto/feedback';
import type { Draw, FailureTag, FeedbackLog, PurchaseTicket, TicketSource } from '@/lib/lotto/types';
import { errorMessage, useData } from './DataProvider';
import { ConfirmDialog } from './ConfirmDialog';
import { QrScannerModal } from './QrScannerModal';
import { PLAY_TYPE_LABEL, playTypeOfGame } from '@/lib/lotto/qr';
import { Ball, Badge, BallRow, Button, Card, ErrorText, GradedBallRow, InfoTooltip, ProTag, SectionHeader, Stat } from './ui';
import { LedgerCard } from './LedgerCard';
import { WeeklyResultCard } from './WeeklyResultCard';
import { calculateLottoLedger } from '@/lib/lotto/ledger';
import { buildWeeklyResultSummary } from '@/lib/lotto/weekly';
import { canAccessFeature, getActivePlanStatus } from '@/lib/plan';
import { termHelp } from '@/lib/manual/content';

const INPUT = 'w-14 rounded-lg border border-slate-300 px-2 py-1.5 text-center text-sm';
const EMPTY_ROW = (): string[] => ['', '', '', '', '', ''];

const won = (krw: number) => `${Math.round(krw).toLocaleString('ko-KR')}원`;
const signedWon = (krw: number) => `${krw >= 0 ? '+' : '−'}${Math.abs(Math.round(krw)).toLocaleString('ko-KR')}원`;

/** 접이식 카드 한 장. 요약 줄은 한 번에 읽히도록 제목 + 짧은 수치만 둔다. */
function FoldCard({ summary, hint, children }: { summary: string; hint?: string; children: ReactNode }) {
  return (
    <details className="group rounded-2xl border border-slate-200 bg-white shadow-sm">
      <summary className="flex min-h-[48px] cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-4 py-3 text-sm font-bold text-slate-800 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 break-keep">{summary}</span>
        <span className="flex items-center gap-2">
          {hint && <span className="text-xs font-semibold text-slate-500">{hint}</span>}
          <span aria-hidden="true" className="text-slate-400 transition group-open:rotate-180">
            ▾
          </span>
        </span>
      </summary>
      <div className="border-t border-slate-100 p-3 sm:p-4">{children}</div>
    </details>
  );
}

const DEVIATION_LABELS: { key: 'sumDelta' | 'oddDelta' | 'highDelta' | 'acDelta' | 'consecDelta' | 'coldDelta'; label: string; unit: string }[] = [
  { key: 'sumDelta', label: '합계', unit: '' },
  { key: 'oddDelta', label: '홀수 개수', unit: '개' },
  { key: 'highDelta', label: '고번호(23~45) 개수', unit: '개' },
  { key: 'acDelta', label: 'AC 값', unit: '' },
  { key: 'consecDelta', label: '연번 쌍', unit: '쌍' },
  { key: 'coldDelta', label: '콜드 번호 개수', unit: '개' },
];

/** 게임 하나를 실제 당첨 결과와 비교해 등수·상금을 계산한다. 추첨 전이면 null. */
function gradeTicket(ticket: PurchaseTicket, draw: Draw | undefined) {
  if (!draw) return null;
  const ranks = ticket.games.map((g) => gradeNumbers(g, draw).rank);
  const winning = ranks.filter((r) => r > 0);
  const prize = ticket.games.reduce((acc, g) => acc + prizeFor(gradeNumbers(g, draw).rank, draw), 0);
  return { ranks, best: winning.length ? Math.min(...winning) : 0, prize };
}

/** 채점 표시 범례. 같은 모양으로 실제 번호 옆에도 표시된다. */
function GradeLegend() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
      <span className="inline-flex items-center gap-1">
        <span className="inline-block h-3 w-3 rounded-full border-2 border-emerald-500" />일치
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="inline-block h-3 w-3 rounded-full border-2 border-blue-500" />보너스 일치
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="inline-block h-3 w-3 rounded-full border-2 border-dashed border-orange-400" />±1 근접
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="inline-block h-3 w-3 rounded-full bg-slate-400 opacity-40" />불일치
      </span>
    </div>
  );
}

function TagBadges({ tags }: { tags: FailureTag[] }) {
  if (tags.length === 0) return <span className="text-xs text-slate-500">태그 없음</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {tags.map((t) => (
        <Badge key={t} tone="red">
          {FAILURE_TAG_LABEL[t]}
        </Badge>
      ))}
    </div>
  );
}

function PurchaseForm() {
  const { latestRound, picks, store, addTicket } = useData();
  const [round, setRound] = useState(latestRound + 1);
  const [source, setSource] = useState<TicketSource>('manual');
  const [memo, setMemo] = useState('');
  const [rows, setRows] = useState<string[][]>([EMPTY_ROW()]);
  const [pasteText, setPasteText] = useState('');
  const [pickId, setPickId] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const roundOptions = useMemo(() => {
    const base = Array.from({ length: 20 }, (_, i) => latestRound + 1 - i);
    return Array.from(new Set([round, ...base])).sort((a, b) => b - a);
  }, [latestRound, round]);

  function updateCell(r: number, c: number, value: string) {
    setRows((prev) => prev.map((row, i) => (i === r ? row.map((cell, j) => (j === c ? value : cell)) : row)));
  }

  function onParse() {
    const parsed = parseGamesText(pasteText);
    const problems = [...parsed.errors];
    let games = parsed.games;
    if (games.length > MAX_GAMES_PER_TICKET) {
      problems.push(`한 번에 최대 ${MAX_GAMES_PER_TICKET}게임까지만 가져옵니다. 나머지는 제외했습니다.`);
      games = games.slice(0, MAX_GAMES_PER_TICKET);
    }
    setErrors(problems);
    if (games.length > 0) setRows(games.map((g) => g.map(String)));
    setNotice(games.length > 0 ? `${games.length}게임을 입력칸에 채웠습니다.` : null);
  }

  function onImportPick() {
    const pick = picks.find((p) => p.id === pickId);
    if (!pick) return;
    setRound(pick.targetRound);
    if (pick.mode !== 'manual') setSource(`mode_${pick.mode}` as TicketSource);
    setRows((prev) => {
      const isBlank = prev.length === 1 && prev[0].every((c) => c === '');
      const base = isBlank ? [] : prev;
      return [...base, pick.numbers.map(String)].slice(0, MAX_GAMES_PER_TICKET);
    });
    setNotice(`보관함 저장 번호 1게임을 가져왔습니다 (${pick.targetRound}회).`);
  }

  async function onSave() {
    setErrors([]);
    setNotice(null);
    const hasBlank = rows.some((r) => r.some((c) => c.trim() === ''));
    if (hasBlank) {
      setErrors(['빈 칸이 있습니다. 모든 번호를 채우거나 빈 게임 행을 삭제하세요.']);
      return;
    }
    const numbers = rows.map((r) => r.map((c) => Number(c.trim())));
    const { games, errors: problems } = normalizeGames(numbers);
    if (problems.length > 0) {
      setErrors(problems);
      return;
    }
    setBusy(true);
    try {
      const result = await addTicket({ round, source, games, cost: games.length * COST_PER_GAME, memo: memo.trim() });
      if (result.added === 0) {
        setErrors(['입력한 게임이 모두 이 회차에 이미 등록된 조합입니다. 저장하지 않았습니다.']);
        return;
      }
      setRows([EMPTY_ROW()]);
      setMemo('');
      setPasteText('');
      const drawn = round <= latestRound;
      const base = drawn ? '저장했습니다. 이미 추첨된 회차라 바로 채점했습니다.' : '저장했습니다. 추첨 대기 중이며 결과가 반영되면 자동으로 채점됩니다.';
      setNotice(result.skipped > 0 ? `${base} 중복 ${result.skipped}게임은 제외했습니다.` : base);
    } catch (e) {
      setErrors([errorMessage(e)]);
    } finally {
      setBusy(false);
    }
  }

  const gameCount = rows.length;
  /* 번호가 하나도 없으면 저장할 게 없으므로 버튼을 막는다 */
  const hasAnyNumber = rows.some((row) => row.some((v) => v.trim() !== ''));
  const disabled = busy || !store || !hasAnyNumber;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="font-semibold text-slate-700">대상 회차</span>
          <select className="w-full rounded-lg border border-slate-300 px-2 py-2" value={round} onChange={(e) => setRound(Number(e.target.value))}>
            {roundOptions.map((r) => (
              <option key={r} value={r}>
                {r}회{r > latestRound ? ' (추첨 대기)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-semibold text-slate-700">구매 출처</span>
          <select className="w-full rounded-lg border border-slate-300 px-2 py-2" value={source} onChange={(e) => setSource(e.target.value as TicketSource)}>
            {TICKET_SOURCES.map((s) => (
              <option key={s} value={s}>
                {TICKET_SOURCE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-semibold text-slate-700">메모 (선택)</span>
          <input className="w-full rounded-lg border border-slate-300 px-2 py-2" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 편의점 자동 3게임" />
        </label>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-semibold text-slate-700">게임 입력 (최대 {MAX_GAMES_PER_TICKET}게임, 1~45 중 6개)</p>
        {rows.map((row, r) => (
          <div key={r} className="flex flex-wrap items-center gap-2">
            <span className="w-14 text-xs font-semibold text-slate-500">게임 {r + 1}</span>
            {row.map((cell, c) => (
              <input
                key={c}
                inputMode="numeric"
                aria-label={`게임 ${r + 1} 번호 ${c + 1}`}
                className={INPUT}
                value={cell}
                onChange={(e) => updateCell(r, c, e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
              />
            ))}
            <Button variant="danger" onClick={() => setRows((prev) => prev.filter((_, i) => i !== r))} disabled={gameCount === 1}>
              삭제
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setRows((prev) => (prev.length < MAX_GAMES_PER_TICKET ? [...prev, EMPTY_ROW()] : prev))} disabled={gameCount >= MAX_GAMES_PER_TICKET}>
            + 게임 추가
          </Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
          <p className="text-sm font-semibold text-slate-700">여러 줄 붙여넣기</p>
          <textarea
            className="h-24 w-full rounded-lg border border-slate-300 p-2 text-sm"
            placeholder={'한 줄에 한 게임씩 입력하세요.\n예)\n3, 14, 22, 31, 40, 44\n5 9 17 23 35 41'}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <Button onClick={onParse} disabled={pasteText.trim() === ''}>
            붙여넣기 내용 적용
          </Button>
        </div>
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
          <p className="text-sm font-semibold text-slate-700">보관함에서 가져오기</p>
          {picks.length === 0 ? (
            <p className="text-xs text-slate-500">보관함에 저장된 번호가 없습니다. 추천기에서 보관함 저장을 먼저 해 보세요.</p>
          ) : (
            <>
              <select className="w-full rounded-lg border border-slate-300 px-2 py-2 text-sm" value={pickId} onChange={(e) => setPickId(e.target.value)}>
                <option value="">번호를 선택하세요</option>
                {picks.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.targetRound}회 · {p.mode === 'manual' ? '수동' : MODE_LABEL[p.mode]} · {p.numbers.join(', ')}
                  </option>
                ))}
              </select>
              <Button onClick={onImportPick} disabled={!pickId}>
                게임으로 추가
              </Button>
            </>
          )}
        </div>
      </div>

      {errors.length > 0 && (
        <div className="space-y-1">
          {errors.map((msg) => (
            <ErrorText key={msg}>{msg}</ErrorText>
          ))}
        </div>
      )}
      {notice && <p className="text-sm font-semibold text-emerald-700">{notice}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={onSave} disabled={disabled}>
          {busy ? '저장 중…' : `구매 내역 저장 (${gameCount}게임 · ${(gameCount * COST_PER_GAME).toLocaleString('ko-KR')}원)`}
        </Button>
        {!store && <span className="text-xs text-slate-500">저장소가 준비되지 않아 저장할 수 없습니다.</span>}
      </div>
    </div>
  );
}

/** 영수증 발행 시각 표시 (YYYY-MM-DD HH:mm). 잘못된 값이면 빈 문자열. */
function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function TicketList() {
  const { tickets, drawsByRound, deleteTicket } = useData();
  const [message, setMessage] = useState<string | null>(null);
  const [filterRound, setFilterRound] = useState<number | 'all'>('all');
  /** 삭제 확인을 기다리는 구매 내역 id */
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const rounds = useMemo(() => Array.from(new Set(tickets.map((t) => t.round))).sort((a, b) => b - a), [tickets]);
  const visibleTickets = filterRound === 'all' ? tickets : tickets.filter((t) => t.round === filterRound);

  async function onDelete() {
    if (deleteId === null) return;
    setDeleting(true);
    try {
      await deleteTicket(deleteId);
      setMessage('구매 내역을 삭제했습니다.');
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setDeleting(false);
      setDeleteId(null);
    }
  }

  if (tickets.length === 0) {
    return <p className="text-sm text-slate-500">아직 입력한 구매 내역이 없습니다.</p>;
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-slate-700">회차 필터</span>
        <select
          className="rounded-lg border border-slate-300 px-2 py-1.5"
          value={filterRound}
          onChange={(e) => setFilterRound(e.target.value === 'all' ? 'all' : Number(e.target.value))}
        >
          <option value="all">전체 ({tickets.length}건)</option>
          {rounds.map((r) => (
            <option key={r} value={r}>
              {r}회 ({tickets.filter((t) => t.round === r).length}건)
            </option>
          ))}
        </select>
      </div>
      {message && <p className="text-xs text-slate-600">{message}</p>}
      <GradeLegend />
      {visibleTickets.map((t) => {
        const draw = drawsByRound.get(t.round);
        const result = gradeTicket(t, draw);
        // 당첨 등수별 건수 요약 (예: "5등 1건 · 4등 1건")
        const tally = new Map<number, number>();
        result?.ranks.forEach((r) => {
          if (r > 0) tally.set(r, (tally.get(r) ?? 0) + 1);
        });
        const winSummary = [...tally.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([rank, count]) => `${RANK_LABEL[rank]} ${count}건`)
          .join(' · ');
        return (
          <div key={t.id} className="rounded-sm border border-slate-300 bg-[#fffdf6] shadow-sm">
            {/* 영수증 머리: 회차 · 출처 · 메모 */}
            <div className="space-y-1 border-b border-dashed border-slate-400 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-base font-bold tracking-tight text-slate-900">{t.round}회 구매 영수증</span>
                <Badge tone="slate">{TICKET_SOURCE_LABEL[t.source]}</Badge>
                <Button variant="danger" className="ml-auto" onClick={() => setDeleteId(t.id)}>
                  삭제
                </Button>
              </div>
              <p className="text-xs text-slate-700">
                {t.memo ? <>메모 · {t.memo}</> : <span className="text-slate-400">메모 없음</span>}
              </p>
              <p className="font-mono text-xs text-slate-600">
                {t.games.length}게임 · {t.cost.toLocaleString('ko-KR')}원 · {formatDate(t.createdAt)}
              </p>
            </div>

            {/* 게임 목록: A~E 슬롯 라벨 + 번호 공. 맞은 번호는 선명하게, 나머지는 흐리게 */}
            <div className="space-y-2 px-4 py-3">
              {t.games.map((g, i) => {
                const hint = draw ? matchHint(g, draw) : null;
                const playType = playTypeOfGame(t, i);
                return (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <span className="w-5 font-mono text-sm font-bold text-slate-700">{SLOT_LABELS[i % SLOT_LABELS.length]}</span>
                    <GradedBallRow numbers={g} draw={draw} size="sm" />
                    {playType && <Badge tone="slate">{PLAY_TYPE_LABEL[playType]}</Badge>}
                    {result && (
                      <span className="text-xs text-slate-600">
                        {RANK_LABEL[result.ranks[i]]}
                        {hint && <span className="ml-1 text-slate-500">· {hint}</span>}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 장 단위 결과 요약 */}
            <div className="border-t border-dashed border-slate-400 px-4 py-3 text-sm">
              {result ? (
                result.best > 0 ? (
                  <p className="font-semibold text-emerald-800">
                    {winSummary} · 당첨금 {result.prize.toLocaleString('ko-KR')}원 / 구매 {t.cost.toLocaleString('ko-KR')}원
                  </p>
                ) : (
                  <p className="text-slate-600">낙첨 · 구매 {t.cost.toLocaleString('ko-KR')}원</p>
                )
              ) : (
                <p className="font-semibold text-amber-700">추첨 대기 중 · 구매 {t.cost.toLocaleString('ko-KR')}원</p>
              )}
            </div>
          </div>
        );
      })}

      <ConfirmDialog
        open={deleteId !== null}
        title="이 구매 내역을 삭제할까요?"
        description="삭제하면 복기 기록과 학습 보정도 그 내역을 빼고 다시 계산됩니다. 되돌릴 수 없습니다."
        confirmLabel={deleting ? '삭제 중…' : '삭제'}
        busy={deleting}
        onConfirm={onDelete}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}

function PostmortemView() {
  const { draws, drawsByRound, feedbackLogs, tickets } = useData();
  const rounds = useMemo(() => feedbackLogs.map((l) => l.round).sort((a, b) => b - a), [feedbackLogs]);
  const [picked, setPicked] = useState<number | null>(null);
  const selected = picked !== null && rounds.includes(picked) ? picked : (rounds[0] ?? null);

  const log: FeedbackLog | null = selected !== null ? (feedbackLogs.find((l) => l.round === selected) ?? null) : null;
  const draw = selected !== null ? drawsByRound.get(selected) : undefined;

  const cold = useMemo(() => {
    if (!draw) return new Set<number>();
    return coldSetBefore(draws.filter((d) => d.round < draw.round));
  }, [draws, draw]);

  const games: { ticket: PurchaseTicket; numbers: number[]; diag: GameDiagnosis | null }[] = useMemo(() => {
    // 선택 회차의 구매 내역을 안에서 골라야 의존성이 안정적이다 (밖에서 만들면 매 렌더 새 배열이 된다).
    const roundTickets = selected !== null ? tickets.filter((t) => t.round === selected) : [];
    return roundTickets.flatMap((t) =>
      t.games.map((numbers, i) => ({
        ticket: t,
        numbers,
        diag: draw ? analyzeGame(numbers, draw, cold, i + 1) : null,
      })),
    );
  }, [tickets, selected, draw, cold]);

  if (feedbackLogs.length === 0) {
    return <p className="text-sm text-slate-500">아직 복기할 기록이 없습니다. 추첨 완료된 회차의 구매 내역을 저장하면 여기에 나타납니다.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-slate-700">회차 선택</span>
        <select className="rounded-lg border border-slate-300 px-2 py-2 text-sm" value={selected ?? ''} onChange={(e) => setPicked(Number(e.target.value))}>
          {rounds.map((r) => (
            <option key={r} value={r}>
              {r}회
            </option>
          ))}
        </select>
      </div>

      {!log || !draw ? (
        <p className="text-sm text-amber-700">추첨 대기 중인 회차입니다. 당첨 번호가 반영되면 복기가 표시됩니다.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="분석 게임 수" value={`${log.totalGames}게임`} hint={`구매 내역 ${log.ticketCount}건`} />
            <Stat
              label="당첨 게임"
              value={`${log.hitSummary.ranks.slice(1).reduce((a, b) => a + b, 0)}게임`}
              hint={log.hitSummary.ranks.slice(1).map((n, i) => (n ? `${i + 1}등 ${n} ` : '')).join('').trim() || '1~5등 없음'}
            />
            <Stat label="평균 일치 번호" value={log.hitSummary.avgMatches.toFixed(2)} hint={`근접(±1) 평균 ${log.hitSummary.avgNearMiss.toFixed(2)}개`} />
            <Stat
              label="회차 수익률"
              value={`${log.hitSummary.cost ? (((log.hitSummary.prize - log.hitSummary.cost) / log.hitSummary.cost) * 100).toFixed(1) : '0.0'}%`}
              hint={`상금 ${log.hitSummary.prize.toLocaleString('ko-KR')}원 / 비용 ${log.hitSummary.cost.toLocaleString('ko-KR')}원`}
            />
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold text-slate-700">게임별 당첨 번호 대조</p>
            <GradeLegend />
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-900">
                <span className="font-semibold">{draw.round}회 당첨 번호</span>
                <BallRow numbers={draw.numbers} size="sm" />
                <span className="font-semibold text-slate-500">+</span>
                <Ball n={draw.bonus} size="sm" />
                <span className="font-semibold">보너스</span>
              </div>
            </div>
            <div className="space-y-2">
              {games.map((g, i) => (
                <div key={i} className="rounded-xl border border-slate-200 p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-bold">게임 {i + 1}</span>
                    <Badge tone="blue">{TICKET_SOURCE_LABEL[g.ticket.source]}</Badge>
                    {g.diag && (
                      <>
                        <Badge tone={g.diag.rank > 0 ? 'green' : 'slate'}>{RANK_LABEL[g.diag.rank]}</Badge>
                        <span className="text-xs text-slate-500">일치 {g.diag.matches}개 · 근접 {g.diag.nearMiss.length}개 · 끝수 일치 {g.diag.lastDigitMatches}종</span>
                      </>
                    )}
                  </div>
                  <GradedBallRow numbers={g.numbers} draw={draw} near={g.diag?.nearMiss} size="sm" />
                  {g.diag && g.diag.rank === 0 && (
                    <div className="mt-2">
                      <TagBadges tags={g.diag.tags} />
                    </div>
                  )}
                </div>
              ))}
              {games.length === 0 && <p className="text-xs text-slate-500">이 회차에 연결된 구매 게임이 없습니다.</p>}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="구간별 편차 (구매 − 실제)">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={log.deviations.zoneDelta.map((v, i) => ({ name: ZONE_LABELS[i], 평균편차: Number(v.toFixed(2)) }))}
                    margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 11 }} width={36} />
                    <Tooltip />
                    <Bar dataKey="평균편차">
                      {log.deviations.zoneDelta.map((v, i) => (
                        <Cell key={i} fill={v > 0 ? '#f43f5e' : '#2563eb'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-slate-500">양수(빨강)는 실제보다 많이 고른 구간, 음수(파랑)는 덜 고른 구간입니다.</p>
            </Card>

            <Card title="편차 요약 · 실패 태그">
              <ul className="space-y-1 text-sm text-slate-700">
                {DEVIATION_LABELS.map((d) => (
                  <li key={d.key} className="flex justify-between">
                    <span>{d.label}</span>
                    <span className="font-semibold">
                      {log.deviations[d.key] > 0 ? '+' : ''}
                      {log.deviations[d.key].toFixed(2)}
                      {d.unit}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 space-y-2">
                {log.failureTags.length === 0 ? (
                  <p className="text-xs text-slate-500">낙첨 게임에서 뚜렷한 편향 태그가 없습니다.</p>
                ) : (
                  log.failureTags.map((t) => (
                    <div key={t.tag} className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge tone="red">{FAILURE_TAG_LABEL[t.tag]}</Badge>
                      <span className="text-xs text-slate-600">낙첨 게임의 {Math.round(t.share * 100)}% ({t.count}게임)</span>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>

          <Card title="진단 카드">
            <div className="space-y-2">
              {log.diagnosisSummary.map((line, i) => (
                <div key={i} className={`rounded-xl p-3 text-sm ${i === 0 ? 'bg-blue-50 text-blue-900' : 'border border-slate-200 text-slate-700'}`}>
                  {line}
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function TrendView() {
  const { feedbackLogs, profile, learningSettings, setLearningStrength, resetLearning } = useData();
  const [draft, setDraft] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const totals = useMemo(() => {
    let games = 0;
    let cost = 0;
    let prize = 0;
    let matchSum = 0;
    let nearSum = 0;
    for (const l of feedbackLogs) {
      games += l.hitSummary.games;
      cost += l.hitSummary.cost;
      prize += l.hitSummary.prize;
      matchSum += l.hitSummary.avgMatches * l.hitSummary.games;
      nearSum += l.hitSummary.avgNearMiss * l.hitSummary.games;
    }
    return {
      games,
      cost,
      prize,
      avgMatches: games ? matchSum / games : 0,
      avgNear: games ? nearSum / games : 0,
      roi: cost ? ((prize - cost) / cost) * 100 : 0,
    };
  }, [feedbackLogs]);

  const roiSeries = useMemo(() => {
    let cost = 0;
    let prize = 0;
    return feedbackLogs.map((l) => {
      cost += l.hitSummary.cost;
      prize += l.hitSummary.prize;
      return { name: `${l.round}회`, 누적수익률: cost ? Number((((prize - cost) / cost) * 100).toFixed(1)) : 0 };
    });
  }, [feedbackLogs]);

  const tagTotals = useMemo(() => {
    const m = new Map<FailureTag, { count: number; rounds: number }>();
    for (const l of feedbackLogs) {
      for (const t of l.failureTags) {
        const cur = m.get(t.tag) ?? { count: 0, rounds: 0 };
        m.set(t.tag, { count: cur.count + t.count, rounds: cur.rounds + 1 });
      }
    }
    return [...m.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 6);
  }, [feedbackLogs]);

  const strength = draft ?? learningSettings?.learningStrength ?? 0.5;

  async function commitStrength() {
    if (draft === null) return;
    try {
      await setLearningStrength(draft);
      setMessage(`학습 강도를 ${Math.round(draft * 100)}%로 저장했습니다.`);
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setDraft(null);
    }
  }

  async function onReset() {
    setResetting(true);
    try {
      await resetLearning();
      setMessage('학습 이력을 초기화했습니다.');
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setResetting(false);
      setResetOpen(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="복기 회차 수" value={`${feedbackLogs.length}회`} />
        <Stat label="누적 게임 수" value={`${totals.games.toLocaleString('ko-KR')}게임`} />
        <Stat label="평균 일치 · 근접" value={`${totals.avgMatches.toFixed(2)} · ${totals.avgNear.toFixed(2)}`} hint="게임당 평균" />
        <Stat label="누적 수익률" value={`${totals.roi.toFixed(1)}%`} hint={`상금 ${totals.prize.toLocaleString('ko-KR')}원 / 비용 ${totals.cost.toLocaleString('ko-KR')}원`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="누적 수익률 추이">
          {roiSeries.length === 0 ? (
            <p className="text-sm text-slate-500">복기 기록이 생기면 추이가 표시됩니다.</p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={roiSeries} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} width={44} unit="%" />
                  <Tooltip />
                  <Line type="monotone" dataKey="누적수익률" stroke="#2563eb" dot={false} strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="자주 나온 실패 원인 (누적)">
          {tagTotals.length === 0 ? (
            <p className="text-sm text-slate-500">아직 누적된 실패 태그가 없습니다.</p>
          ) : (
            <ul className="space-y-2">
              {tagTotals.map(([tag, v]) => (
                <li key={tag} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <Badge tone="red">{FAILURE_TAG_LABEL[tag]}</Badge>
                  <span className="text-xs text-slate-600">{v.count}게임 · {v.rounds}회차에서 발생</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="누적 보정 프로필 (다음 회차 추천에 적용)">
        {!profile ? (
          <p className="text-sm text-slate-500">프로필을 계산하는 중입니다.</p>
        ) : (
          <div className="space-y-3 text-sm text-slate-700">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="반영 회차" value={`${profile.roundsUsed}회`} hint={profile.latestRound ? `최신 ${profile.latestRound}회까지` : '아직 없음'} />
              <Stat label="실효 보정 폭" value={`${Math.round(profile.effectiveStrength * 100)}%`} hint={`워밍업 ${Math.round(profile.warmUpScale * 100)}%`} />
              <Stat label="합계 중심 이동" value={`${profile.sumShift > 0 ? '+' : ''}${profile.sumShift.toFixed(1)}`} hint={`허용 폭 ×${profile.sumWindowScale.toFixed(2)}`} />
              <Stat label="콜드 번호 보정" value={`${profile.coldWeightBias > 0 ? '+' : ''}${(profile.coldWeightBias * 100).toFixed(1)}%`} hint={`최소 AC ${profile.minAcThreshold}`} />
            </div>

            <div>
              <p className="mb-1 font-semibold">구간 가중 배수</p>
              <div className="grid grid-cols-5 gap-2 text-center text-xs">
                {profile.zoneMultipliers.map((m, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 p-2">
                    <p className="text-slate-500">{ZONE_LABELS[i]}</p>
                    <p className={`text-base font-bold ${m > 1 ? 'text-emerald-700' : m < 1 ? 'text-rose-600' : 'text-slate-800'}`}>×{m.toFixed(2)}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1 font-semibold">모드 신뢰 가중치 (합 100%, 각 최소 15%)</p>
              <div className="flex flex-wrap gap-2">
                {(['A', 'B', 'C'] as const).map((m, i) => (
                  <Badge key={m} tone="blue">
                    {MODE_LABEL[m]} {sharesTo100(['A', 'B', 'C'].map((k) => profile.modeWeights[k as 'A' | 'B' | 'C']))[i]}%
                  </Badge>
                ))}
              </div>
            </div>

            {profile.avoidBirthdayBias && (
              <p className="text-xs text-amber-800">생일 번호(1~31) 편중이 반복되어 32 이상 번호를 최소 {profile.minHighNumbers}개 포함하도록 유도합니다.</p>
            )}

            <div>
              <p className="mb-1 font-semibold">보정 설명</p>
              <ul className="list-inside list-disc space-y-1 text-xs text-slate-600">
                {profile.explainabilityLogs.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Card>

      <Card title="학습 설정">
        <div className="space-y-3">
          <div>
            <label className="flex items-center justify-between text-sm font-semibold text-slate-700">
              <span className="flex items-center">
                학습 강도
                <InfoTooltip title="학습 강도" text={termHelp('학습 강도')} />
              </span>
              <span>{Math.round(strength * 100)}%</span>
            </label>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(strength * 100)}
              onChange={(e) => setDraft(Number(e.target.value) / 100)}
              onPointerUp={commitStrength}
              onKeyUp={commitStrength}
              onBlur={commitStrength}
              className="w-full"
              aria-label="학습 강도"
            />
            <p className="text-xs text-slate-500">강도를 0%로 두면 보정 없이 기준 전략만 사용합니다. 과거 회차 가중치는 감쇠(0.85)되며, 보정 폭은 최소 3회차가 쌓인 뒤 완전히 적용됩니다.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="danger" onClick={() => setResetOpen(true)} disabled={resetting}>
              학습 이력 초기화
            </Button>
            {learningSettings && learningSettings.resetAfterRound > 0 && (
              <span className="text-xs text-slate-500">{learningSettings.resetAfterRound}회 이하 구매 내역은 학습에서 제외됩니다.</span>
            )}
          </div>
          {message && <p className="text-xs text-slate-600">{message}</p>}
        </div>
      </Card>

      <ConfirmDialog
        open={resetOpen}
        title="학습 이력을 초기화할까요?"
        description="복기 기록이 지워지고, 지금까지의 구매 내역은 학습에 더 이상 반영되지 않습니다. 구매 내역과 보관함은 그대로 남으며, 되돌릴 수 없습니다."
        confirmLabel={resetting ? '초기화 중…' : '초기화'}
        busy={resetting}
        onConfirm={onReset}
        onCancel={() => setResetOpen(false)}
      />
    </div>
  );
}

export function FeedbackLoop() {
  const { tickets, draws, drawsByRound, feedbackError, storeInfo, addTicket } = useData();
  const [qrOpen, setQrOpen] = useState(false);
  const [qrNotice, setQrNotice] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const manualRef = useRef<HTMLDetailsElement>(null);
  const planStatus = getActivePlanStatus();
  const adaptiveOpen = canAccessFeature('adaptive_feedback', planStatus.tier);

  const ledger = useMemo(() => calculateLottoLedger(tickets, draws), [tickets, draws]);
  const ledgerLine = ledger.ticketCount === 0 ? '기록 없음' : `누적 구매 ${won(ledger.totalSpent)} · 당첨 ${won(ledger.totalWon)}`;

  /* 가장 최근에 추첨이 끝난 회차의 순손익 한 줄 요약. 회차가 없으면 안내 문구. */
  const weeklyLine = useMemo(() => {
    const graded = [...new Set(tickets.map((t) => t.round))].filter((r) => drawsByRound.has(r)).sort((a, b) => b - a);
    const draw = graded.length > 0 ? drawsByRound.get(graded[0]) : undefined;
    if (!draw) return '추첨 완료 회차 없음';
    const summary = buildWeeklyResultSummary(tickets, draw);
    return `${summary.round}회 순손익 ${signedWon(summary.netProfit)}`;
  }, [tickets, drawsByRound]);

  function openQr() {
    setQrNotice(null);
    setQrOpen(true);
  }

  /* '번호 직접 입력' 버튼은 접힌 수동 입력 폼을 펼치고 그 자리로 이동한다. */
  function openManual() {
    setManualOpen(true);
    requestAnimationFrame(() => manualRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="구매 복기 & 학습"
        description="영수증을 올리면 추첨 뒤 자동 채점합니다."
      />

      {!adaptiveOpen && (
        <Card title={<span className="inline-flex flex-wrap items-center gap-2">자가학습 복기 <ProTag unlocked={false} /></span>}>
          <p className="text-sm text-slate-700">
            구매 복기와 자가학습 보정은 Pro 요금제에서 사용할 수 있습니다. 누적 로또 가계부는 계속 확인할 수 있습니다.
          </p>
        </Card>
      )}

      {adaptiveOpen && (
        <>
      {/* 1. 입력 행동: 첫 화면에서 바로 보이는 주 버튼 */}
      <section className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-3 shadow-sm sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button variant="primary" className="min-h-[52px] w-full text-base sm:flex-1" onClick={openQr}>
            📷 영수증 QR · 온라인 캡처 입력
          </Button>
          <Button className="min-h-[48px] w-full bg-white sm:w-auto" onClick={openManual}>
            ✏️ 번호 직접 입력
          </Button>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          종이 영수증은 QR로, 온라인 티켓은 캡처·붙여넣기로 한 번에 등록됩니다.
        </p>
        {qrNotice && <p className="mt-2 text-sm font-semibold text-emerald-700">{qrNotice}</p>}
      </section>

      <QrScannerModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onConfirm={async (receipt) => {
          const result = await addTicket({
            round: receipt.round,
            source: receipt.source,
            games: receipt.games,
            gameSources: receipt.gameSources,
            playTypes: receipt.playTypes,
            cost: receipt.games.length * COST_PER_GAME,
            memo: '영수증·캡처 입력',
          });
          if (result.added === 0) {
            setQrNotice(`${receipt.round}회: 모든 게임이 이미 등록된 조합이라 저장하지 않았습니다.`);
          } else {
            setQrNotice(
              `${receipt.round}회에 ${result.added}게임을 등록했습니다.${result.skipped > 0 ? ` 중복 ${result.skipped}게임은 제외했습니다.` : ''}`,
            );
          }
          return { added: result.added };
        }}
      />

      {/* 2. 결과: 입력 바로 아래에 내 영수증과 채점 결과를 둔다 */}
      <Card title="내 구매 영수증 · 채점 결과">
        <div className="space-y-3">
          {tickets.length === 0 ? (
            <p className="text-sm text-slate-600">
              위의 <strong>📷 영수증 QR · 온라인 캡처 입력</strong>으로 영수증을 올리면 여기에 바로 채점 결과가 쌓입니다.
            </p>
          ) : null}
          <TicketList />
        </div>
      </Card>

      {/* 3. 수동 입력: 필요할 때만 펼치는 접이식 폼 */}
      <details
        ref={manualRef}
        open={manualOpen}
        onToggle={(e) => setManualOpen(e.currentTarget.open)}
        className="group rounded-2xl border border-slate-200 bg-white shadow-sm"
      >
        <summary className="flex min-h-[48px] cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-4 py-3 text-sm font-bold text-slate-700 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 break-keep">✏️ 직접 번호 수동 입력 (선택)</span>
          <span className="flex items-center gap-2 text-xs font-normal text-slate-500">
            번호를 손으로 적을 때
            <span aria-hidden="true" className="text-slate-400 transition group-open:rotate-180">
              ▾
            </span>
          </span>
        </summary>
        <div className="border-t border-slate-100 p-4 sm:p-5">
          <PurchaseForm />
        </div>
      </details>

      {feedbackError && (
        <Card title="복기 계산 오류">
          <ErrorText>{feedbackError}</ErrorText>
          <p className="mt-2 text-xs text-slate-500">회차 데이터는 정상입니다. Supabase 테이블(purchase_tickets, feedback_logs)이 준비되었는지 확인하세요.</p>
        </Card>
      )}

      {/* 4. 설명: 접힌 안내 */}
      <details className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-600">
        <summary className="cursor-pointer list-none font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
          복기 엔진 안내 (도박사의 오류 방지) ▾
        </summary>
        <div className="mt-2 space-y-2">
          <p>
            실제로 산 번호를 입력하면 추첨 결과와 자동으로 대조해 낙첨 원인을 분석하고, 그 결과를 다음 회차 추천에 조금씩 반영합니다.
          </p>
          <p className="rounded-xl bg-amber-50 p-3 text-amber-900">
            <strong>중요:</strong> 이 엔진은 당첨 확률을 높이지 않습니다. 로또는 매 회차 독립 무작위 추첨이므로 과거 낙첨이 쌓였다고 다음 회차 당첨 확률이 올라가지 않습니다(도박사의 오류).
            보정은 같은 방향으로 반복되는 <strong>선택 편향</strong>(구간 쏠림, 합계, 홀짝, 콜드 비중, 생일 번호 편중)만 줄이는 것이 목적입니다.
          </p>
          {storeInfo && <p className="text-slate-500">저장 방식: {storeInfo.label}</p>}
        </div>
      </details>

      {/* 5. 회차별 복기 · 누적 학습: 무거운 분석은 접어 둔다 */}
      <FoldCard summary="B. 회차별 복기" hint="회차 선택 · 게임별 대조 · 편차">
        <PostmortemView />
      </FoldCard>

      <FoldCard summary="C. 누적 학습 · 추세 · 보정 프로필" hint="누적 수익률 · 학습 강도">
        <TrendView />
      </FoldCard>
        </>
      )}

      {/* 6. 요약 카드: 두 카드를 접어서 결과 뒤로 내린다 (무료 요금제에서도 가계부는 그대로 보인다) */}
      <FoldCard summary="📊 주간 당첨 결과 카드" hint={weeklyLine}>
        <WeeklyResultCard />
      </FoldCard>

      <FoldCard summary="💰 누적 로또 가계부" hint={ledgerLine}>
        <LedgerCard />
      </FoldCard>

      <p className="text-center text-xs text-slate-400">
        선택 게임과 당첨 번호의 일치 여부는 추첨 결과가 반영된 뒤에 계산됩니다. 상금은 회차별 공식 1·2·3·4·5등 금액을 기준으로 합니다.
      </p>
    </div>
  );
}
