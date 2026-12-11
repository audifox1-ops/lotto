'use client';

import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { TICKET_SOURCE_LABEL } from '@/lib/lotto/feedback';
import { createScanGate, parseLottoQr, type ParsedReceipt, type ScanGate } from '@/lib/lotto/qr';
import { errorMessage } from './DataProvider';
import { Ball, Badge, Button, ErrorText } from './ui';

type Tab = 'camera' | 'upload' | 'paste';

const TAB_LABEL: Record<Tab, string> = {
  camera: '카메라 스캔',
  upload: '영수증 사진 업로드',
  paste: 'QR 주소 붙여넣기',
};

const SOURCE_TONE = { auto: 'slate', manual: 'blue', semi_auto: 'amber' } as const;
const GAME_SOURCE_LABEL = { auto: '자동', manual: '수동', semi_auto: '반자동' } as const;

const MAX_CAMERA_WIDTH = 720;
const MAX_IMAGE_SIDE = 1600;
const VIBRATE_MS = 50;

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
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanKey, setScanKey] = useState(0);
  const [pasteText, setPasteText] = useState('');
  const [continuous, setContinuous] = useState(true);
  const [savedCount, setSavedCount] = useState(0);
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  // 연속 스캔 세션 상태. 렌더와 무관하게 바로 읽고 써야 하므로 ref 로 둔다.
  const gateRef = useRef<ScanGate>(createScanGate());
  const savingRef = useRef(false);
  const countRef = useRef(0);

  useEffect(() => {
    if (!open) {
      setReceipt(null);
      setError(null);
      setPasteText('');
      setScanKey(0);
      return;
    }
    // 새로 열 때마다 연속 스캔 세션을 새로 시작한다 (중복 기록과 누적 수 초기화).
    gateRef.current = createScanGate();
    countRef.current = 0;
    setSavedCount(0);
    setLastMessage(null);
  }, [open]);

  if (!open) return null;

  /** QR 원문을 해석해 미리보기를 연다 (단일 모드·붙여넣기·사진). 실패하면 오류를 보여주고 입력 단계에 머문다. */
  function handleRaw(raw: string) {
    const result = parseLottoQr(raw);
    if (result.ok) {
      setReceipt(result.receipt);
      setError(null);
    } else {
      setError(result.error);
      // 카메라는 다시 스캔할 수 있도록 재시작한다.
      setScanKey((k) => k + 1);
    }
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
    setBusy(true);
    try {
      const raw = await decodeImageFile(file);
      if (!raw) {
        setError('영수증에서 QR 코드를 찾지 못했습니다. 밝은 곳에서 QR 이 선명하게 보이도록 다시 찍어 주세요.');
        return;
      }
      handleRaw(raw);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function onSave() {
    if (!receipt) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(receipt);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="동행복권 QR 구매 내역 입력" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-3">
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl sm:max-h-[90vh] sm:rounded-2xl sm:p-5">
        <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-slate-300 sm:hidden" />
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">동행복권 영수증 QR 입력</h3>
          <button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] touch-manipulation rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-100">
            닫기 ✕
          </button>
        </div>

        {receipt ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">
              <strong>{receipt.round}회</strong> 구매 내역 {receipt.games.length}게임 · 출처{' '}
              <Badge tone="blue">{TICKET_SOURCE_LABEL[receipt.source]}</Badge>
            </p>
            <div className="space-y-2">
              {receipt.games.map((g, i) => (
                <div key={i} className="rounded-xl border border-slate-200 p-3">
                  <div className="mb-2 flex items-center gap-2 text-xs">
                    <span className="font-semibold">게임 {i + 1}</span>
                    <Badge tone={SOURCE_TONE[receipt.gameSources[i]]}>{GAME_SOURCE_LABEL[receipt.gameSources[i]]}</Badge>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {g.map((n) => (
                      <Ball key={n} n={n} size="sm" />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {error && <ErrorText>{error}</ErrorText>}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={onSave} disabled={busy}>
                {busy ? '저장 중…' : '구매 내역에 저장'}
              </Button>
              <Button onClick={() => setReceipt(null)} disabled={busy}>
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
                  <span className="font-semibold">영수증 사진 선택 또는 촬영</span>
                  <span className="text-xs text-slate-500">모바일에서는 바로 촬영할 수 있습니다. 데스크톱에서는 저장된 사진을 고르세요.</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={busy}
                    onChange={(e) => {
                      void onFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                    className="text-sm"
                  />
                </label>
                {busy && <p className="text-xs text-slate-500">QR 코드를 찾는 중…</p>}
              </div>
            )}

            {tab === 'paste' && (
              <div className="space-y-2">
                <p className="text-xs text-slate-500">
                  스마트폰 카메라로 QR 을 인식해 복사한 주소(예: http://m.dhlottery.co.kr/?v=…)나 v 값을 붙여넣으세요.
                </p>
                <textarea
                  className="h-24 w-full rounded-lg border border-slate-300 p-2 text-sm"
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="http://m.dhlottery.co.kr/?v=1254q010203040506m070809101112s1314151617181234567890"
                />
                <Button variant="primary" onClick={() => handleRaw(pasteText)} disabled={pasteText.trim() === ''}>
                  주소 해석
                </Button>
              </div>
            )}

            {error && <ErrorText>{error}</ErrorText>}
          </div>
        )}
      </div>
    </div>
  );
}
