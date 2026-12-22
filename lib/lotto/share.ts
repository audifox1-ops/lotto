import { ballColor, COST_PER_GAME, MAX_TOTAL_GAMES, NUM_MAX, NUM_MIN, PICK_COUNT, RANK_LABEL, SLOT_LABELS } from './constants';
import { gameMetrics } from './analytics';
import type { SharePayload } from './types';
import type { WeeklyResultSummary } from './weekly';

const pad = (n: number) => String(n).padStart(2, '0');
export const DISCLAIMER = '※ 로또는 매 회차 독립 추첨이며 당첨을 보장하지 않습니다.';

/** 앱 자체를 공유할 때 쓰는 제목. 당첨을 보장한다는 표현은 넣지 않는다. */
export const APP_SHARE_TITLE = 'Lotto Quant Lab — 로또 6/45 데이터 분석 & 자율 추천';

/** 앱 공유 본문: 짧은 소개 한 줄과 현재 접속 주소 */
export function buildAppShareText(origin: string): string {
  return `${APP_SHARE_TITLE}\n${origin}`;
}

/** 앱 공유 결과에 따라 버튼 옆에 보여 줄 안내. 공유 시트를 띄웠거나 닫았을 때는 조용히 넘긴다. */
export function appShareNotice(outcome: 'shared' | 'copied' | 'cancelled' | 'failed'): string | null {
  if (outcome === 'copied') return '앱 주소를 복사했습니다.';
  if (outcome === 'failed') return '공유하지 못했습니다. 주소를 복사해 주세요.';
  return null;
}

/** 용지(영수증) 단위로 묶인 게임 목록. 한 장은 최대 5게임이다. */
export type SlipGroups = number[][][];

/** 메모 앱용: 장 단위로 구분해 출력한다. 장이 하나뿐이면 장 머리글을 생략한다. */
export function formatReceiptMemo(round: number, mode: string, slips: SlipGroups): string {
  const total = slips.reduce((acc, s) => acc + s.length, 0);
  const lines = [`[로또 ${round}회 추천 · 모드 ${mode} · ${total}게임]`];
  slips.forEach((games, si) => {
    if (slips.length > 1) lines.push('', `[${si + 1}장 · ${slipPriceLabel(games.length)}]`);
    games.forEach((nums, i) => lines.push(`${SLOT_LABELS[i]} ${nums.map(pad).join(' - ')}`));
  });
  lines.push('', DISCLAIMER);
  return lines.join('\n');
}

/** 카카오톡용: 장 단위 머리글(예: [1장 · 5,000원]) 아래에 A~E 슬롯으로 나열한다. */
export function formatReceiptKakao(round: number, mode: string, slips: SlipGroups): string {
  const total = slips.reduce((acc, s) => acc + s.length, 0);
  const lines = [`🎱 로또 ${round}회 추천 번호 (모드 ${mode}) · ${total}게임`, ''];
  slips.forEach((games, si) => {
    lines.push(`[${si + 1}장 · ${slipPriceLabel(games.length)}]`);
    games.forEach((nums, i) => {
      const m = gameMetrics(nums);
      lines.push(`${SLOT_LABELS[i]} ${nums.map(pad).join(' · ')}  (합 ${m.sum}, AC ${m.ac})`);
    });
  });
  lines.push('', DISCLAIMER);
  return lines.join('\n');
}

/** 금액 표시용 (예: 5게임 → 5,000원) */
export function slipPriceLabel(games: number): string {
  return `${(games * COST_PER_GAME).toLocaleString('ko-KR')}원`;
}

/** 메모 앱 붙여넣기용 일반 텍스트. */
export function formatMemo(round: number, mode: string, games: number[][]): string {
  const lines = [`[로또 ${round}회 추천 · 모드 ${mode}]`];
  games.forEach((nums, i) => lines.push(`게임 ${i + 1}: ${nums.map(pad).join(' - ')}`));
  lines.push(DISCLAIMER);
  return lines.join('\n');
}

/** 카카오톡 붙여넣기용 텍스트 (합계·AC 요약 포함). */
export function formatKakao(round: number, mode: string, games: number[][]): string {
  const lines = [`🎱 로또 ${round}회 추천 번호 (모드 ${mode})`, ''];
  games.forEach((nums, i) => {
    const m = gameMetrics(nums);
    lines.push(`${i + 1}️⃣ ${nums.map(pad).join(' · ')}  (합 ${m.sum}, AC ${m.ac})`);
  });
  lines.push('', DISCLAIMER);
  return lines.join('\n');
}

/** 공유 URL 쿼리 문자열 생성: ?r=1254&m=A&g=4-12-19-27-35-42,... */
export function encodeSharePayload(p: SharePayload): string {
  const games = p.games.map((g) => [...g].sort((a, b) => a - b).join('-')).join(',');
  return `?r=${p.round}&m=${encodeURIComponent(p.mode)}&g=${games}`;
}

/** 쿼리 문자열을 검증하며 복원한다. 형식이 맞지 않으면 null. */
export function decodeSharePayload(search: string): SharePayload | null {
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const round = Number(params.get('r'));
  const mode = params.get('m') ?? '';
  const raw = params.get('g') ?? '';
  if (!Number.isInteger(round) || round < 1) return null;
  if (!['A', 'B', 'C', 'D', 'manual'].includes(mode)) return null;

  const parts = raw.split(',').filter((s) => s.length > 0);
  if (parts.length === 0 || parts.length > MAX_TOTAL_GAMES) return null;

  const games: number[][] = [];
  for (const part of parts) {
    const nums = part.split('-').map((s) => Number(s));
    if (nums.length !== PICK_COUNT) return null;
    if (nums.some((n) => !Number.isInteger(n) || n < NUM_MIN || n > NUM_MAX)) return null;
    if (new Set(nums).size !== PICK_COUNT) return null;
    games.push([...nums].sort((a, b) => a - b));
  }
  return { round, mode, games };
}

export function buildShareUrl(origin: string, pathname: string, p: SharePayload): string {
  return `${origin}${pathname}${encodeSharePayload(p)}`;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG 생성에 실패했습니다.'))), 'image/png');
  });
}

function drawBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, n: number, filled: boolean) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = filled ? ballColor(n) : '#ffffff';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = filled ? 'rgba(0,0,0,0.25)' : '#94a3b8';
  ctx.stroke();
  ctx.fillStyle = '#111827';
  ctx.font = `bold ${Math.round(r * 0.9)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(pad(n), x, y + 2);
}

/** 모바일 공유용 결과 카드(PNG). 고해상도(2배)로 그린다. */
export async function renderShareCard(p: SharePayload): Promise<Blob> {
  const scale = 2;
  const width = 1080;
  const height = 420 + p.games.length * 240 + 160;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('캔버스를 사용할 수 없습니다.');
  ctx.scale(scale, scale);

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#1e3a8a');
  bg.addColorStop(1, '#2563eb');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.fillText(`로또 ${p.round}회 추천`, 60, 120);
  ctx.font = '36px system-ui, sans-serif';
  ctx.fillText(`모드 ${p.mode} · 통계 참고용`, 60, 180);

  let y = 300;
  p.games.forEach((nums, i) => {
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fillRect(40, y - 60, width - 80, 200);
    ctx.fillStyle = '#1f2937';
    ctx.font = 'bold 36px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`게임 ${i + 1}`, 70, y - 12);
    const m = gameMetrics(nums);
    ctx.font = '26px system-ui, sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText(`합 ${m.sum} · 홀${m.odd}:짝${m.even} · 저${m.low}:고${m.high} · AC ${m.ac}`, 70, y + 26);
    nums.forEach((n, j) => drawBall(ctx, 110 + j * 150, y + 88, 52, n, true));
    y += 240;
  });

  ctx.fillStyle = '#dbeafe';
  ctx.font = '28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(DISCLAIMER, width / 2, height - 60);
  return canvasToBlob(canvas);
}

/**
 * 로또 용지 형태의 7x7 OMR 가이드(PNG). 번호 1~45 를 행 우선으로 배치하고,
 * 추천 번호는 빨간 원으로 칠해 표시한다. 게임마다 한 장씩 세로로 쌓는다.
 */
export async function renderOmrSheet(games: number[][], round: number): Promise<Blob> {
  const cell = 96;
  const margin = 60;
  const titleH = 120;
  const gridH = 7 * cell;
  const blockH = titleH + gridH + 60;
  const width = margin * 2 + 7 * cell;
  const height = blockH * games.length + margin;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('캔버스를 사용할 수 없습니다.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  games.forEach((nums, gi) => {
    const top = margin / 2 + gi * blockH;
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.fillText(`${round}회 · 게임 ${gi + 1}`, margin, top + 60);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(margin - 10, top + titleH - 10, 7 * cell + 20, gridH + 20);

    const chosen = new Set(nums);
    for (let n = NUM_MIN; n <= NUM_MAX; n++) {
      const idx = n - 1;
      const row = Math.floor(idx / 7);
      const col = idx % 7;
      const cx = margin + col * cell + cell / 2;
      const cy = top + titleH + row * cell + cell / 2;
      const r = cell * 0.36;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      if (chosen.has(n)) {
        ctx.fillStyle = '#e11d48';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#475569';
        ctx.stroke();
        ctx.fillStyle = '#334155';
      }
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pad(n), cx, cy + 1);
    }
  });

  return canvasToBlob(canvas);
}

/* ------------------------------------------------------------ 주간 결과 카드 (PNG) */

/** 주간 당첨 결과 요약 카드(PNG). 회차·구매액·당첨금·등수·베스트 조합을 담는다. 고해상도(2배)로 그린다. */
export async function renderWeeklyResultCard(s: WeeklyResultSummary): Promise<Blob> {
  const scale = 2;
  const width = 1080;
  const bestH = s.best ? 260 : 0;
  const height = 620 + bestH + 140;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('캔버스를 사용할 수 없습니다.');
  ctx.scale(scale, scale);

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(1, '#1e3a8a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 60px system-ui, sans-serif';
  ctx.fillText(`${s.round}회 주간 당첨 결과`, 60, 110);
  ctx.font = '32px system-ui, sans-serif';
  ctx.fillStyle = '#bfdbfe';
  ctx.fillText(`영수증 ${s.receiptCount}장 · ${s.gameCount}게임`, 60, 165);

  const krw = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;
  const stats: [string, string][] = [
    ['총 구매액', krw(s.totalCost)],
    ['총 당첨금', krw(s.totalPrize)],
    ['순손익', `${s.netProfit >= 0 ? '+' : '−'}${Math.abs(Math.round(s.netProfit)).toLocaleString('ko-KR')}원`],
    ['회수율 (ROI)', `${s.roiPercent.toFixed(1)}%`],
  ];
  stats.forEach(([label, value], i) => {
    const x = 40 + (i % 2) * 510;
    const y = 220 + Math.floor(i / 2) * 150;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x, y, 490, 120);
    ctx.fillStyle = '#bfdbfe';
    ctx.font = '28px system-ui, sans-serif';
    ctx.fillText(label, x + 24, y + 42);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.fillText(value, x + 24, y + 96);
  });

  const ranks = [1, 2, 3, 4, 5].map((r) => `${RANK_LABEL[r]} ${s.rankCounts[r]}`).join('  ·  ');
  ctx.fillStyle = '#ffffff';
  ctx.font = '30px system-ui, sans-serif';
  ctx.fillText(ranks, 60, 540);
  ctx.fillText(`낙첨 ${s.rankCounts[0]}게임`, 60, 585);

  if (s.best) {
    const top = 620;
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fillRect(40, top, width - 80, bestH - 20);
    ctx.fillStyle = '#1f2937';
    ctx.font = 'bold 34px system-ui, sans-serif';
    const bonus = s.best.bonusHit ? ' + 보너스' : '';
    ctx.fillText(`베스트 게임 · ${s.best.matches}개 일치${bonus} · ${RANK_LABEL[s.best.rank]}`, 70, top + 60);
    s.best.numbers.forEach((n, j) => drawBall(ctx, 110 + j * 150, top + 150, 52, n, true));
  }

  ctx.fillStyle = '#dbeafe';
  ctx.font = '26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(DISCLAIMER, width / 2, height - 60);
  return canvasToBlob(canvas);
}

/** 공유 가능 여부 (Web Share API 로 파일까지 보낼 수 있는지). */
export function canShareFiles(file: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  return typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
}

/** 텍스트 네이티브 공유가 가능한지 */
export function canNativeShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

function downloadFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * PNG 를 OS 공유 시트로 보낸다. 파일 공유가 안 되면 PNG 를 내려받고 안내를 돌려준다.
 * 사용자가 공유 창을 닫은 경우는 'cancelled'.
 */
export async function sharePngOrDownload(
  blob: Blob,
  filename: string,
  title: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: 'image/png' });
  if (canShareFiles(file)) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      // 그 밖의 오류는 아래 다운로드로 대신한다.
    }
  }
  downloadFile(blob, filename);
  return 'downloaded';
}

/**
 * 텍스트를 OS 공유 시트로 보낸다. 지원하지 않으면 클립보드 복사로 대신한다.
 * url 을 주면 공유 시트에는 링크로 함께 넘기고, 클립보드 복사 본문에 주소가 없을 때만 뒤에 붙인다.
 * 반환값은 실제로 어떻게 처리했는지 (공유 / 복사 / 취소 / 실패).
 */
export async function shareTextOrCopy(
  text: string,
  title: string,
  url?: string,
): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (canNativeShare()) {
    try {
      await navigator.share(url ? { title, text, url } : { title, text });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    const clip = url && !text.includes(url) ? `${text}\n${url}` : text;
    await navigator.clipboard.writeText(clip);
    return 'copied';
  } catch {
    return 'failed';
  }
}
