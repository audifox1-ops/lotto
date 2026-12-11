import { COST_PER_GAME, SLIP_GAMES, SLOT_LABELS } from './constants';
import { canvasToBlob, DISCLAIMER, sharePngOrDownload } from './share';
import { validateCustomNumbers, type SlotLabel } from './pickEditor';

/**
 * 복권 용지 한 장을 PNG 이미지로 만드는 모듈.
 *
 * - 순수 함수(buildSlipShareData, omrCellOf, slipShareFileName, formatSlipCopyText, formatKstStamp)는
 *   브라우저 없이 테스트할 수 있다.
 * - renderLottoSlipCard 만 Canvas 를 쓴다.
 * 한 장은 항상 A~E 다섯 슬롯이며, 비어 있는 슬롯은 null 로 두고 용지 위치(줄)를 그대로 유지한다.
 */

export const SLIP_CANVAS_WIDTH = 1600;
export const SLIP_CANVAS_HEIGHT = 1040;
const OMR_COLS = 7;

/** 슬롯 한 줄 입력. slotLabel 은 용지 안 위치(A~E)와 같아야 한다. */
export interface SlipShareSlotInput {
  slotLabel: SlotLabel;
  numbers: number[] | null;
  roleLabel?: string;
}

export interface SlipShareInput {
  round: number;
  slipNumber: number;
  totalSlips?: number;
  /** 항상 A~E 순서로 최대 5개. 빠진 자리는 빈 슬롯으로 취급한다. */
  slots: (SlipShareSlotInput | null)[];
  proofCode?: string;
  generatedAtKst?: string;
}

export interface SlipShareSlot {
  slotLabel: SlotLabel;
  numbers: number[] | null;
  roleLabel: string | null;
}

export interface SlipShareData {
  round: number;
  slipNumber: number;
  totalSlips: number;
  /** 항상 길이 5 (A~E) */
  slots: SlipShareSlot[];
  activeCount: number;
  amountKrw: number;
  proofCode: string | null;
  generatedAtKst: string | null;
}

/** 입력을 검증하고 정확히 다섯 슬롯으로 정규화한다. 잘못된 입력은 한국어 메시지로 예외를 던진다. */
export function buildSlipShareData(input: SlipShareInput): SlipShareData {
  if (!Number.isInteger(input.round) || input.round < 1) throw new Error('회차 번호가 올바르지 않습니다.');
  if (!Number.isInteger(input.slipNumber) || input.slipNumber < 1) throw new Error('용지 번호가 올바르지 않습니다.');
  if (input.slots.length > SLIP_GAMES) throw new Error(`한 장에는 최대 ${SLIP_GAMES}게임까지 담을 수 있습니다.`);
  const totalSlips = input.totalSlips ?? input.slipNumber;
  if (!Number.isInteger(totalSlips) || totalSlips < input.slipNumber) throw new Error('전체 용지 수가 올바르지 않습니다.');

  const slots: SlipShareSlot[] = [];
  for (let i = 0; i < SLIP_GAMES; i++) {
    const label = SLOT_LABELS[i];
    const raw = input.slots[i] ?? null;
    if (raw && raw.slotLabel !== label) throw new Error(`슬롯 순서가 맞지 않습니다. ${i + 1}번째 줄은 ${label}여야 합니다.`);
    if (!raw || raw.numbers === null) {
      slots.push({ slotLabel: label, numbers: null, roleLabel: null });
      continue;
    }
    const problem = validateCustomNumbers(raw.numbers);
    if (problem) throw new Error(`${label}줄: ${problem}`);
    slots.push({
      slotLabel: label,
      numbers: [...raw.numbers].sort((a, b) => a - b),
      roleLabel: raw.roleLabel?.trim() || null,
    });
  }

  const activeCount = slots.filter((s) => s.numbers !== null).length;
  return {
    round: input.round,
    slipNumber: input.slipNumber,
    totalSlips,
    slots,
    activeCount,
    amountKrw: activeCount * COST_PER_GAME,
    proofCode: input.proofCode?.trim() || null,
    generatedAtKst: input.generatedAtKst?.trim() || null,
  };
}

/** 번호(1~45)의 7×7 OMR 격자 위치. 1 → (0,0), 7 → (0,6), 8 → (1,0), 45 → (6,2). */
export function omrCellOf(n: number): { row: number; col: number } {
  if (!Number.isInteger(n) || n < 1 || n > 45) throw new Error(`OMR 격자 범위를 벗어난 번호입니다: ${n}`);
  return { row: Math.floor((n - 1) / OMR_COLS), col: (n - 1) % OMR_COLS };
}

/** 저장 파일명: lotto-r{회차}-slip{용지 번호}.png */
export function slipShareFileName(round: number, slipNumber: number): string {
  return `lotto-r${round}-slip${slipNumber}.png`;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 텍스트 복사용. 빈 슬롯은 '건너뛰기'로 적는다. */
export function formatSlipCopyText(data: SlipShareData): string {
  const amount = data.amountKrw.toLocaleString('ko-KR');
  const head = `[로또 6/45 · 제${data.round}회 · ${data.slipNumber}번째 장 · ${data.activeCount}게임 · ${amount}원]`;
  const lines = [head];
  for (const slot of data.slots) {
    if (slot.numbers === null) {
      lines.push(`${slot.slotLabel} 건너뛰기`);
      continue;
    }
    const role = slot.roleLabel ? ` (${slot.roleLabel})` : '';
    lines.push(`${slot.slotLabel} ${slot.numbers.map(pad).join(' · ')}${role}`);
  }
  lines.push('', DISCLAIMER);
  return lines.join('\n');
}

/** 생성 시각을 한국 시간 표기로 바꾼다. 예: 2026. 12. 11. 14:05 */
export function formatKstStamp(date: Date): string {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/* ------------------------------------------------------------ Canvas 렌더러 */

const COLORS = {
  paper: '#faf8f3',
  frame: '#d6d3cc',
  coral: '#d9483b',
  ink: '#111827',
  muted: '#6b7280',
  line: '#e7e2d6',
  outline: '#d4a59c',
  body: '#374151',
  white: '#ffffff',
};
const FONT = 'system-ui, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

const MARGIN = 70;
const COL_TOP = 200;
const COL_BOTTOM = 820;
const COL_GAP = 22;
const COL_W = Math.floor((SLIP_CANVAS_WIDTH - MARGIN * 2 - COL_GAP * (SLIP_GAMES - 1)) / SLIP_GAMES);
const HEADER_BAR_H = 64;
const CELL = 35;
const GRID_TOP = COL_TOP + 96;

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function setText(ctx: CanvasRenderingContext2D, font: string, color: string, align: CanvasTextAlign, baseline: CanvasTextBaseline) {
  ctx.font = `${font} ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
}

function drawPaper(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, SLIP_CANVAS_WIDTH, SLIP_CANVAS_HEIGHT);
  ctx.strokeStyle = COLORS.frame;
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, SLIP_CANVAS_WIDTH - 12, SLIP_CANVAS_HEIGHT - 12);
}

/** 실제 OMR 용지의 가장자리 타이밍 마크(검은 작은 사각형). */
function drawTimingMarks(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = COLORS.ink;
  for (let x = MARGIN; x < SLIP_CANVAS_WIDTH - MARGIN; x += 34) {
    ctx.fillRect(x, 14, 12, 16);
    ctx.fillRect(x, SLIP_CANVAS_HEIGHT - 30, 12, 16);
  }
  for (let y = COL_TOP; y < COL_BOTTOM; y += 40) {
    ctx.fillRect(SLIP_CANVAS_WIDTH - 30, y, 16, 12);
  }
}

function drawHeader(ctx: CanvasRenderingContext2D, data: SlipShareData) {
  roundRectPath(ctx, MARGIN, 70, 220, 56, 14);
  ctx.fillStyle = COLORS.coral;
  ctx.fill();
  setText(ctx, 'bold 28px', COLORS.white, 'center', 'middle');
  ctx.fillText('Lotto 6/45', MARGIN + 110, 99);

  setText(ctx, 'bold 46px', COLORS.ink, 'left', 'alphabetic');
  ctx.fillText(`제 ${data.round}회 추천 마킹 용지`, MARGIN + 246, 112);
  setText(ctx, '26px', COLORS.muted, 'left', 'alphabetic');
  const of = data.totalSlips > 1 ? ` · 총 ${data.totalSlips}장` : '';
  ctx.fillText(`${data.slipNumber}번째 장${of}`, MARGIN + 246, 150);

  setText(ctx, 'bold 42px', COLORS.ink, 'right', 'alphabetic');
  ctx.fillText(`${data.activeCount}게임 · ${data.amountKrw.toLocaleString('ko-KR')}원`, SLIP_CANVAS_WIDTH - MARGIN, 112);
  setText(ctx, '22px', COLORS.muted, 'right', 'alphabetic');
  ctx.fillText('Lotto Quant Lab', SLIP_CANVAS_WIDTH - MARGIN, 150);

  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(MARGIN, 178);
  ctx.lineTo(SLIP_CANVAS_WIDTH - MARGIN, 178);
  ctx.stroke();
}

function drawGrid(ctx: CanvasRenderingContext2D, x: number, marked: Set<number>) {
  const gridLeft = x + Math.floor((COL_W - CELL * OMR_COLS) / 2);
  for (let n = 1; n <= 45; n++) {
    const { row, col } = omrCellOf(n);
    const cx = gridLeft + col * CELL + CELL / 2;
    const cy = GRID_TOP + row * CELL + CELL / 2;
    if (marked.has(n)) {
      // 사인펜으로 꾹 칠한 듯한 둥근 세로 마킹 블록
      roundRectPath(ctx, cx - 15, cy - 13, 30, 26, 9);
      ctx.fillStyle = COLORS.ink;
      ctx.fill();
      setText(ctx, 'bold 15px', COLORS.white, 'center', 'middle');
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, 13, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.white;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.outline;
      ctx.stroke();
      setText(ctx, 'bold 15px', COLORS.body, 'center', 'middle');
    }
    ctx.fillText(pad(n), cx, cy + 1);
  }
}

function drawColumn(ctx: CanvasRenderingContext2D, index: number, slot: SlipShareSlot) {
  const x = MARGIN + index * (COL_W + COL_GAP);
  const filled = slot.numbers !== null;

  roundRectPath(ctx, x, COL_TOP, COL_W, COL_BOTTOM - COL_TOP, 14);
  ctx.fillStyle = COLORS.white;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = COLORS.line;
  ctx.stroke();

  roundRectPath(ctx, x, COL_TOP, COL_W, HEADER_BAR_H, 14);
  ctx.fillStyle = COLORS.coral;
  ctx.fill();
  setText(ctx, 'bold 44px', COLORS.white, 'left', 'alphabetic');
  ctx.fillText(slot.slotLabel, x + 22, COL_TOP + 46);
  setText(ctx, filled ? 'bold 26px' : '24px', filled ? COLORS.white : 'rgba(255,255,255,0.8)', 'right', 'alphabetic');
  ctx.fillText(filled ? `${COST_PER_GAME.toLocaleString('ko-KR')}원` : '미선택', x + COL_W - 22, COL_TOP + 44);

  drawGrid(ctx, x, new Set(slot.numbers ?? []));

  if (!filled) {
    // 빈 슬롯: 격자를 살짝 가리고 점선 박스 안에 '건너뛰기'
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillRect(x + 14, GRID_TOP - 8, COL_W - 28, CELL * OMR_COLS + 16);
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLORS.muted;
    ctx.strokeRect(x + 16, GRID_TOP - 6, COL_W - 32, CELL * OMR_COLS + 12);
    ctx.setLineDash([]);
    setText(ctx, 'bold 36px', COLORS.muted, 'center', 'middle');
    ctx.fillText('건너뛰기', x + COL_W / 2, GRID_TOP + CELL * 3.5 - 6);
    setText(ctx, '22px', COLORS.muted, 'center', 'middle');
    ctx.fillText('마킹 생략', x + COL_W / 2, GRID_TOP + CELL * 3.5 + 26);
    return;
  }

  const nums = slot.numbers as number[];
  const sorted = [...nums].sort((a, b) => a - b);
  setText(ctx, '22px', COLORS.muted, 'left', 'alphabetic');
  ctx.fillText('선택 번호', x + 22, 630);
  setText(ctx, 'bold 34px', COLORS.ink, 'left', 'alphabetic');
  ctx.fillText(sorted.slice(0, 3).map(pad).join(' · '), x + 22, 678);
  ctx.fillText(sorted.slice(3).map(pad).join(' · '), x + 22, 724);
  if (slot.roleLabel) {
    setText(ctx, '22px', COLORS.muted, 'left', 'alphabetic');
    ctx.fillText(slot.roleLabel, x + 22, 770);
  }
}

function drawFooter(ctx: CanvasRenderingContext2D, data: SlipShareData) {
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(MARGIN, 866);
  ctx.lineTo(SLIP_CANVAS_WIDTH - MARGIN, 866);
  ctx.stroke();

  setText(ctx, '22px', COLORS.muted, 'left', 'alphabetic');
  const left: string[] = [];
  if (data.generatedAtKst) left.push(`생성 ${data.generatedAtKst}`);
  if (data.proofCode) left.push(`무결성 코드 ${data.proofCode}`);
  if (left.length === 0) left.push('Lotto Quant Lab · 통계 분석 도구');
  left.forEach((line, i) => ctx.fillText(line, MARGIN, 906 + i * 32));

  setText(ctx, '22px', COLORS.muted, 'right', 'alphabetic');
  ctx.fillText('통계 분석 참고용 조합이며 당첨을 보장하지 않습니다', SLIP_CANVAS_WIDTH - MARGIN, 906);
}

/** 한 장의 OMR 복권 용지를 1600×1040 PNG Blob 으로 그린다. 브라우저에서만 동작한다. */
export async function renderLottoSlipCard(data: SlipShareData): Promise<Blob> {
  if (typeof document === 'undefined') throw new Error('브라우저에서만 용지 이미지를 만들 수 있습니다.');
  const canvas = document.createElement('canvas');
  canvas.width = SLIP_CANVAS_WIDTH;
  canvas.height = SLIP_CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('캔버스를 사용할 수 없습니다.');

  drawPaper(ctx);
  drawTimingMarks(ctx);
  drawHeader(ctx, data);
  data.slots.forEach((slot, i) => drawColumn(ctx, i, slot));
  drawFooter(ctx, data);
  return canvasToBlob(canvas);
}

/** 용지 PNG 를 만들어 OS 공유 시트로 보낸다. 파일 공유가 안 되면 내려받는다. */
export async function shareOrDownloadSlipImage(data: SlipShareData): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await renderLottoSlipCard(data);
  return sharePngOrDownload(blob, slipShareFileName(data.round, data.slipNumber), `제${data.round}회 추천 마킹 용지`);
}
