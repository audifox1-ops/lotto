'use client';

import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { TICKET_SOURCE_LABEL, validateGame } from '@/lib/lotto/feedback';
import {
  recognizeOnlineTicketImage,
  parseOnlineTicketText,
  MAX_ONLINE_ROUND,
  ONLINE_GAME_LIMIT,
  type OnlineTicketRow,
} from '@/lib/lotto/onlineTicket';
import { createScanGate, parseLottoQr, PLAY_TYPE_OF_SOURCE, type ParsedReceipt, type ScanGate } from '@/lib/lotto/qr';
import { errorMessage } from './DataProvider';
import type { GameSource, PlayType } from '@/lib/lotto/types';
import { Badge, Button, ErrorText } from './ui';

type Tab = 'camera' | 'upload' | 'paste';

const TAB_LABEL: Record<Tab, string> = {
  camera: '카메라 스캔',
  upload: '영수증·캡처 업로드',
  paste: 'QR·텍스트 붙여넣기',
};

const GAME_SOURCE_LABEL = { auto: '자동', manual: '수동', semi_auto: '반자동' } as const;
const SOURCE_TONE = { auto: 'slate', manual: 'blue', semi_auto: 'amber' } as const;
const GAME_LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;
const PLAY_COUNT = 6;
/** 화면 쪽 구매 방식(PlayType) → 저장소 값 */
const SOURCE_OF_PLAY_TYPE = { auto: 'auto', manual: 'manual', semi: 'semi_auto' } as const;

const MAX_CAMERA_WIDTH = 720;
const MAX_IMAGE_SIDE = 1600;
const VIBRATE_MS = 50;

/** 확인 화면에서 직접 고칠 수 있는 형태 (입력 중 빈 칸을 허용하려고 문자열로 둔다) */
interface EditableRow {
  key: number;
  /** 게임 이름표 (A~E). OCR 이 못 읽었으면 순서로 붙인다. */
  label: string;
  source: GameSource;
  /** 항상 6칸. 읽지 못한 칸은 빈 문자열 */
  numbers: string[];
  /** OCR 이 번호를 다 읽지 못한 줄이면 true (노랗게 표시해 바로 눈에 띄게) */
  partial: boolean;
}

interface EditableReceipt {
  round: string;
  rows: EditableRow[];
}

const toSlots = (numbers: number[]): string[] => {
  const slots = numbers.slice(0, PLAY_COUNT).map(String);
  while (slots.length < PLAY_COUNT) slots.push('');
  return slots;
};

const blankRow = (key: number, label: string, source: GameSource): EditableRow => ({
  key,
  label,
  source,
  numbers: toSlots([]),
  partial: false,
});

function toEditable(receipt: ParsedReceipt, rows?: OnlineTicketRow[] | null): EditableReceipt {
  // 이름표는 서로 겹치지 않게 준다. OCR 이 읽은 A~E 를 먼저 믿고, 없거나 겹치면 순서로 붙인다.
  const used = new Set<string>();
  const labelAt = (letter: string | undefined, index: number): string => {
    const candidates = [letter && /^[A-E]$/.test(letter) ? letter : '', GAME_LETTERS[index] ?? ''];
    for (const label of candidates) {
      if (label && !used.has(label)) {
        used.add(label);
        return label;
      }
    }
    return '';
  };
  const editable: EditableRow[] =
    rows && rows.length > 0
      ? rows.map((row, i) => ({
          key: i,
          label: labelAt(row.letter, i),
          source: SOURCE_OF_PLAY_TYPE[row.playType],
          numbers: toSlots(row.game ?? row.numbers),
          partial: !row.game,
        }))
      : receipt.games.map((game, i) => ({
          key: i,
          label: labelAt(GAME_LETTERS[i], i),
          source: receipt.gameSources[i] ?? 'manual',
          numbers: toSlots(game),
          partial: false,
        }));
  return { round: String(receipt.round), rows: editable };
}

/** 확인 화면의 출처 배지: 번호가 들어 있는 줄의 방식이 모두 같으면 그 방식, 섞였으면 혼합 */
function draftSource(draft: EditableReceipt): ParsedReceipt['source'] {
  const sources = new Set(
    draft.rows.filter((row) => row.numbers.some((n) => n.trim() !== '')).map((row) => row.source),
  );
  if (sources.size === 0) return 'manual';
  if (sources.size === 1) return [...sources][0];
  return 'mixed';
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 읽을 수 없습니다. 다른 사진으로 다시 시도해 주세요.'));
    img.src = url;
  });
}

/** 사진 파일에서 QR 원문을 찾는다. QR 이 없으면 null. */
async function decodeImageFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('이미지 처리를 시작할 수 없습니다.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(data.data, data.width, data.height, { inversionAttempts: 'attemptBoth' });
    return code?.data ?? null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 카메라 프레임을 jsQR 로 계속 인식한다.
 * - 단일 모드: 인식되면 onDetected 를 한 번 호출하고 스트림을 즉시 끈다.
 * - 연속 모드: 스트림을 끄지 않고 인식될 때마다 onDetected 를 호출한다. 중복 차단은 호출하는 쪽이 맡는다.
 */
function CameraScanner({
  continuous,
  onDetected,
  onCameraError,
}: {
  continuous: boolean;
  onDetected: (raw: string) => void;
  onCameraError: (msg: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // 콜백과 모드는 ref 로 보관해, 부모가 다시 그려도 카메라가 재시작되지 않게 한다.
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const onCameraErrorRef = useRef(onCameraError);
  onCameraErrorRef.current = onCameraError;
  const continuousRef = useRef(continuous);
  continuousRef.current = continuous;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let frame = 0;
    let stopped = false;

    const stopAll = () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };

    const tick = () => {
      if (stopped) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
        const scale = Math.min(1, MAX_CAMERA_WIDTH / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(data.data, data.width, data.height, { inversionAttempts: 'dontInvert' });
          if (code?.data) {
            if (!continuousRef.current) {
              stopAll();
              onDetectedRef.current(code.data);
              return;
            }
            onDetectedRef.current(code.data);
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('이 브라우저에서는 카메라를 사용할 수 없습니다. 영수증 사진 업로드를 이용해 주세요.');
        }
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = s;
        video.setAttribute('playsinline', 'true');
        await video.play();
        frame = requestAnimationFrame(tick);
      } catch (e) {
        if (!stopped) onCameraErrorRef.current(e instanceof Error ? e.message : '카메라를 열 수 없습니다. 권한을 확인해 주세요.');
      }
    }

    void start();
    return stopAll;
  }, []);

  return (
    <div className="space-y-2">
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
        <video ref={videoRef} muted className="h-full w-full object-cover" />
        <div className="pointer-events-none absolute inset-8 rounded-xl border-2 border-dashed border-amber-300/80" />
      </div>
      <canvas ref={canvasRef} className="hidden" />
      <p className="text-xs text-slate-500">
        {continuous
          ? '여러 영수증의 QR 코드를 차례로 점선 안에 비춰 주세요. 같은 영수증은 한 번만 저장됩니다.'
          : '영수증의 QR 코드를 점선 안에 맞춰 주세요. 인식되면 자동으로 카메라가 꺼집니다.'}
      </p>
    </div>
  );
}

/** 연속 스캔에서 영수증 한 장을 저장한 결과. added 는 실제로 새로 등록된 게임 수다. */
export interface ReceiptConfirmResult {
  added: number;
}

export interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  /**
   * 영수증 한 장을 저장한다. 실패하면 예외를 던지고 모달은 열린 상태로 남는다.
   * added 는 새로 등록된 게임 수이며, 전부 이미 등록된 영수증이면 0이다.
   */
  onConfirm: (receipt: ParsedReceipt) => Promise<ReceiptConfirmResult>;
}

export function QrScannerModal({ open, onClose, onConfirm }: QrScannerModalProps) {
  const [tab, setTab] = useState<Tab>('camera');
  const [receipt, setReceipt] = useState<ParsedReceipt | null>(null);
  const [draft, setDraft] = useState<EditableReceipt | null>(null);
  /** OCR 이 읽은 줄 단위 결과 (일부만 읽힌 줄 포함). QR 영수증에는 없다. */
  const [ocrRows, setOcrRows] = useState<OnlineTicketRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [scanKey, setScanKey] = useState(0);
  const [pasteText, setPasteText] = useState('');
  const [ocrText, setOcrText] = useState<string | null>(null);
  const [continuous, setContinuous] = useState(true);
  const [savedCount, setSavedCount] = useState(0);
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  // 연속 스캔 세션 상태. 렌더와 무관하게 바로 읽고 써야 하므로 ref 로 둔다.
  const gateRef = useRef<ScanGate>(createScanGate());
  const savingRef = useRef(false);
  const countRef = useRef(0);
  // 추가한 게임 줄마다 안정적인 key 를 준다.
  const rowKeyRef = useRef(0);

  useEffect(() => {
    if (!open) {
      setReceipt(null);
      setDraft(null);
      setOcrRows(null);
      setError(null);
      setPasteText('');
      setOcrText(null);
      setScanKey(0);
      return;
    }
    // 새로 열 때마다 연속 스캔 세션을 새로 시작한다 (중복 기록과 누적 수 초기화).
    gateRef.current = createScanGate();
    countRef.current = 0;
    rowKeyRef.current = 0;
    setSavedCount(0);
    setLastMessage(null);
  }, [open]);

  if (!open) return null;

  function showReceipt(next: ParsedReceipt, rows?: OnlineTicketRow[] | null) {
    rowKeyRef.current = 1000;
    setReceipt(next);
    setOcrRows(rows ?? null);
    setDraft(toEditable(next, rows));
    setError(null);
  }

  /** QR 원문을 해석해 미리보기를 연다 (단일 모드·사진). 실패하면 오류를 보여주고 입력 단계에 머문다. */
  function handleRaw(raw: string) {
    const result = parseLottoQr(raw);
    if (result.ok) {
      showReceipt(result.receipt);
    } else {
      setError(result.error);
      // 카메라는 다시 스캔할 수 있도록 재시작한다.
      setScanKey((k) => k + 1);
    }
  }

  /** 붙여넣은 글자: QR 주소를 먼저 보고, 아니면 온라인 티켓 글자로 읽는다. */
  function handlePaste() {
    const qr = parseLottoQr(pasteText);
    if (qr.ok) {
      showReceipt(qr.receipt);
      return;
    }
    const online = parseOnlineTicketText(pasteText);
    if (online.ok) {
      showReceipt(online.receipt, online.rows);
      return;
    }
    setError(online.error);
  }

  /** 연속 모드에서 카메라 인식 결과를 처리한다. 모달은 닫지 않고, 같은 영수증은 한 번만 저장한다. */
  async function saveContinuous(raw: string) {
    if (savingRef.current) return;
    if (!gateRef.current.accept(raw, Date.now())) return;
    const parsed = parseLottoQr(raw);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    savingRef.current = true;
    setError(null);
    navigator.vibrate?.(VIBRATE_MS);
    try {
      const result = await onConfirm(parsed.receipt);
      gateRef.current.markDone(raw);
      if (result.added > 0) {
        countRef.current += 1;
        setSavedCount(countRef.current);
        setLastMessage(`${parsed.receipt.round}회 영수증 추가됨 (누적 ${countRef.current}장)`);
      } else {
        setLastMessage(`${parsed.receipt.round}회: 이미 등록된 게임이라 추가하지 않았습니다.`);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      savingRef.current = false;
    }
  }

  function handleCameraRaw(raw: string) {
    if (continuous) {
      void saveContinuous(raw);
    } else {
      handleRaw(raw);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setOcrText(null);
    setBusy(true);
    setBusyMessage('QR 코드를 찾는 중…');
    try {
      const raw = await decodeImageFile(file);
      if (raw) {
        handleRaw(raw);
        return;
      }
      // QR 이 없는 온라인 구매 티켓 캡처: 번호를 OCR 로 읽는다.
      const { text, result } = await recognizeOnlineTicketImage(file, { onStatus: setBusyMessage });
      setOcrText(text.trim());
      if (result.ok) {
        showReceipt(result.receipt, result.rows);
      } else {
        setError(result.error);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setBusyMessage(null);
    }
  }

  function setDraftRound(value: string) {
    setDraft((d) => (d ? { ...d, round: value.replace(/[^\d]/g, '').slice(0, 4) } : d));
  }

  function setDraftNumber(rowIndex: number, numberIndex: number, value: string) {
    setDraft((d) => {
      if (!d) return d;
      const rows = d.rows.map((row, i) =>
        i === rowIndex
          ? { ...row, numbers: row.numbers.map((n, j) => (j === numberIndex ? value.replace(/[^\d]/g, '').slice(0, 2) : n)) }
          : row,
      );
      return { ...d, rows };
    });
  }

  /** 빈 칸을 채운 줄은 노란 강조를 풀어 준다. */  /** 게임 줄을 하나 더한다 (최대 5게임). 이미 쓴 이름표는 피한다. */
  function addRow() {
    setDraft((d) => {
      if (!d || d.rows.length >= ONLINE_GAME_LIMIT) return d;
      const used = new Set(d.rows.map((row) => row.label));
      const label = GAME_LETTERS.find((letter) => !used.has(letter)) ?? '';
      const fallbackSource: GameSource = d.rows.at(-1)?.source ?? 'manual';
      const key = (rowKeyRef.current += 1);
      return { ...d, rows: [...d.rows, blankRow(key, label, fallbackSource)] };
    });
  }

  function removeRow(rowIndex: number) {
    setDraft((d) => {
      if (!d || d.rows.length <= 1) return d;
      return { ...d, rows: d.rows.filter((_, i) => i !== rowIndex) };
    });
  }

  /** 수정한 미리보기를 저장 가능한 영수증으로 만든다. 잘못된 값이 있으면 오류 문구를 돌려준다. */
  function buildEditedReceipt(): { receipt: ParsedReceipt } | { error: string } {
    if (!receipt || !draft) return { error: '구매 내역이 없습니다.' };
    const round = Number(draft.round);
    if (!Number.isInteger(round) || round < 1 || round > MAX_ONLINE_ROUND) {
      return { error: `회차는 1~${MAX_ONLINE_ROUND} 사이 숫자로 입력해 주세요.` };
    }
    const games: number[][] = [];
    const gameSources: GameSource[] = [];
    const playTypes: PlayType[] = [];
    for (let i = 0; i < draft.rows.length; i++) {
      const row = draft.rows[i];
      // 아무 번호도 넣지 않은 빈 줄은 저장하지 않는다 (실수로 추가한 줄).
      if (row.numbers.every((n) => n.trim() === '')) continue;
      const label = row.label ? `${row.label}게임` : `게임 ${i + 1}`;
      const missing = row.numbers.filter((n) => n.trim() === '').length;
      if (missing > 0) return { error: `${label}: 번호 ${missing}개가 비어 있습니다. 6개를 모두 채워 주세요.` };
      const numbers = row.numbers.map((n) => Number(n));
      const problem = validateGame(numbers);
      if (problem) return { error: `${label}: ${problem}` };
      games.push([...numbers].sort((a, b) => a - b));
      gameSources.push(row.source);
      playTypes.push(PLAY_TYPE_OF_SOURCE[row.source]);
    }
    if (games.length === 0) return { error: '게임이 없습니다.' };
    const uniqueSources = new Set(gameSources);
    const source: ParsedReceipt['source'] = uniqueSources.size === 1 ? gameSources[0] : 'mixed';
    return { receipt: { ...receipt, round, games, gameSources, playTypes, source } };
  }

  async function onSave() {
    if (!receipt) return;
    const built = buildEditedReceipt();
    if ('error' in built) {
      setError(built.error);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(built.receipt);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="동행복권 영수증·온라인 티켓 입력" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-3">
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl sm:max-h-[90vh] sm:rounded-2xl sm:p-5">
        <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-slate-300 sm:hidden" />
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">동행복권 영수증·온라인 티켓 입력</h3>
          <button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] touch-manipulation rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-100">
            닫기 ✕
          </button>
        </div>

        {receipt && draft ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-slate-700">
              <label className="flex items-center gap-1">
                <span>회차</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="회차"
                  value={draft.round}
                  onChange={(e) => setDraftRound(e.target.value)}
                  className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right text-sm font-bold text-slate-900"
                />
                <span>회</span>
              </label>
              <span>
                {draft.rows.length}게임 · 출처 <Badge tone="blue">{TICKET_SOURCE_LABEL[draftSource(draft)]}</Badge>
              </span>
            </div>
            <p className="text-xs text-slate-500">인식이 틀렸으면 숫자를 눌러 직접 고친 뒤 저장하세요.</p>
            {ocrRows !== null && draft.rows.length < ONLINE_GAME_LIMIT && (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                인식된 게임이 {draft.rows.length}개입니다. 티켓에 게임이 더 있으면 아래 ‘＋ 게임 추가’로 넣어 주세요.
              </p>
            )}
            {receipt.warnings?.map((w, i) => (
              <p key={i} className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                {w}
              </p>
            ))}
            <div className="space-y-2">
              {draft.rows.map((row, i) => {
                const source = row.source;
                const missing = row.numbers.some((n) => n.trim() === '');
                return (
                  <div
                    key={row.key}
                    className={`rounded-xl border p-3 ${missing ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'}`}
                  >
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold">{row.label ? `${row.label}게임` : `게임 ${i + 1}`}</span>
                      <Badge tone={SOURCE_TONE[source]}>{GAME_SOURCE_LABEL[source]}</Badge>
                      {missing && <span className="font-semibold text-amber-800">읽지 못한 칸을 채워 주세요</span>}
                      {row.partial && !missing && <span className="text-amber-700">일부만 인식한 줄</span>}
                      <button
                        type="button"
                        onClick={() => removeRow(i)}
                        disabled={busy || draft.rows.length <= 1}
                        aria-label={`${row.label ? `${row.label}게임` : `${i + 1}번째 게임`} 삭제`}
                        className="ml-auto min-h-[32px] rounded-lg border border-slate-300 px-2 text-xs font-semibold text-slate-600 hover:border-rose-300 hover:text-rose-600 disabled:opacity-40"
                      >
                        삭제
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {row.numbers.map((n, j) => (
                        <input
                          key={j}
                          type="text"
                          inputMode="numeric"
                          aria-label={`${row.label ? `${row.label}게임` : `게임 ${i + 1}`} ${j + 1}번째 번호`}
                          value={n}
                          onChange={(e) => setDraftNumber(i, j, e.target.value)}
                          placeholder="--"
                          className={`h-10 w-10 rounded-full border text-center text-sm font-bold text-slate-900 focus:border-blue-500 focus:outline-none ${
                            n.trim() === '' ? 'border-amber-400 bg-white' : 'border-slate-300'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            <Button onClick={addRow} disabled={busy || draft.rows.length >= ONLINE_GAME_LIMIT}>
              ＋ 게임 추가 ({draft.rows.length}/{ONLINE_GAME_LIMIT})
            </Button>
            {error && <ErrorText>{error}</ErrorText>}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={onSave} disabled={busy}>
                {busy ? '저장 중…' : '구매 내역에 저장'}
              </Button>
              <Button
                onClick={() => {
                  setReceipt(null);
                  setDraft(null);
                  setError(null);
                }}
                disabled={busy}
              >
                다시 입력
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1" role="tablist">
              {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => {
                    setTab(t);
                    setError(null);
                  }}
                  className={`rounded-lg px-3 py-2 text-sm font-semibold ${
                    tab === t ? 'bg-blue-600 text-white' : 'border border-slate-300 text-slate-700'
                  }`}
                >
                  {TAB_LABEL[t]}
                </button>
              ))}
            </div>

            {tab === 'camera' && (
              <div className="space-y-3">
                <CameraScanner
                  key={scanKey}
                  continuous={continuous}
                  onDetected={handleCameraRaw}
                  onCameraError={(msg) => setError(msg)}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={continuous}
                    onClick={() => setContinuous((v) => !v)}
                    className={`min-h-[44px] touch-manipulation rounded-lg border px-3 py-2 text-sm font-semibold ${
                      continuous ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 text-slate-700'
                    }`}
                  >
                    연속 스캔 모드 {continuous ? 'ON' : 'OFF'}
                  </button>
                  <span className="text-xs text-slate-500">
                    {continuous ? '인식된 영수증을 바로 저장하고 카메라를 계속 켜 둡니다.' : '인식되면 확인 화면을 띄운 뒤 저장합니다.'}
                  </span>
                </div>
                {continuous && lastMessage && (
                  <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
                    {lastMessage}
                  </p>
                )}
                {continuous && (
                  <Button variant="primary" onClick={onClose}>
                    스캔 완료 · {savedCount}장 확인하기
                  </Button>
                )}
              </div>
            )}

            {tab === 'upload' && (
              <div className="space-y-2">
                <label className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
                  <span className="font-semibold">영수증 사진 또는 온라인 티켓 캡처 선택</span>
                  <span className="text-xs text-slate-500">
                    종이 영수증은 QR 로, 온라인 구매 티켓(로또6/45 티켓 보기)은 화면 캡처로 등록합니다.
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={busy}
                    onChange={(e) => {
                      void onFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                    className="text-sm"
                  />
                </label>
                {busy && <p role="status" className="text-xs font-semibold text-blue-700">{busyMessage ?? '사진을 읽는 중…'}</p>}
                {ocrText !== null && ocrText.length === 0 && !busy && (
                  <p className="text-xs text-slate-500">캡처에서 글자를 찾지 못했습니다. 티켓 번호 부분이 잘 보이게 다시 캡처해 주세요.</p>
                )}
              </div>
            )}

            {tab === 'paste' && (
              <div className="space-y-2">
                <p className="text-xs text-slate-500">
                  종이 영수증 QR 주소(예: http://m.dhlottery.co.kr/?v=…)나, 온라인 티켓 화면에서 복사한 글자(예: 1254회 / A 수동 11 21 32 36 41 44)를
                  붙여넣으세요.
                </p>
                <textarea
                  className="h-28 w-full rounded-lg border border-slate-300 p-2 text-sm"
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={'http://m.dhlottery.co.kr/?v=1254q010203040506m070809101112\n또는\n1254회\nA 수동(낙첨) 11 21 32 36 41 44'}
                />
                <Button variant="primary" onClick={handlePaste} disabled={pasteText.trim() === ''}>
                  해석
                </Button>
              </div>
            )}

            {error && <ErrorText>{error}</ErrorText>}
            {ocrText !== null && ocrText.length > 0 && !receipt && tab === 'upload' && (
              <details className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                <summary className="cursor-pointer font-semibold">읽은 글자 보기</summary>
                <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[11px]">{ocrText}</pre>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
