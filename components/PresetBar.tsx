'use client';

import { useEffect, useState } from 'react';
import {
  addPreset,
  BUILTIN_PRESET_RECENT3,
  BUILTIN_PRESET_TOP10,
  loadPresets,
  recent3DrawsExclude,
  removePreset,
  savePresets,
  subscribePresets,
  top10HotExclude,
  MAX_PRESETS,
  PRESET_NAME_MAX,
  type NumberPreset,
} from '@/lib/lotto/presets';
import type { Draw } from '@/lib/lotto/types';
import { Button } from './ui';

interface PresetBarProps {
  draws: Draw[];
  /** 지금 입력창에 들어 있는 고정수·제외수 */
  fixed: number[];
  excluded: number[];
  /** 프리셋을 적용한다. 고정수와 제외수가 겹치면 고정수에서 뺀다. onPresetTap 이 없을 때만 쓰는 기본 경로이다. */
  onApply: (fixed: number[], excluded: number[]) => void;
  notify: (message: string) => void;
  /** 지금 적용 중인 프리셋 id (없으면 null). 활성 칩을 검게 표시하고 안내 줄에 쓴다. */
  activePresetId?: string | null;
  /**
   * 칩을 탭했을 때. 적용인지 해제인지는 상위가 activePresetId 를 보고 정한다.
   * 되돌리기 기록을 남기려면 이 콜백을 넘겨야 한다.
   */
  onPresetTap?: (presetId: string, nextFixed: number[], nextExcluded: number[]) => void;
  /** 직전 상태가 있을 때 true. 되돌리기 버튼이 보인다. */
  canUndo?: boolean;
  onUndo?: () => void;
  /** 고정수나 제외수가 하나라도 있을 때 true. 초기화 버튼이 보인다. */
  hasValues?: boolean;
  onClear?: () => void;
}

const CHIP =
  'inline-flex min-h-[44px] shrink-0 snap-start items-center gap-1 rounded-full border px-4 text-sm font-semibold touch-manipulation transition';

const BUILTIN_LABEL: Record<string, string> = {
  [BUILTIN_PRESET_RECENT3]: '최근 3회 번호 제외',
  [BUILTIN_PRESET_TOP10]: '최다 출현 Top10 제외',
};

/**
 * 고정수·제외수 스마트 프리셋 바. 모바일에서는 가로로 스와이프한다.
 * 내장 프리셋 2개(최근 3회 제외 · 최다 출현 Top10 제외)와 사용자 프리셋(최대 5개)을 보여 준다.
 * 적용 중인 칩은 검게 표시되며, 다시 탭하면 적용 전 상태로 돌아간다. 되돌리기·초기화 버튼은 상태 줄에 둔다.
 */
export function PresetBar({
  draws,
  fixed,
  excluded,
  onApply,
  notify,
  activePresetId = null,
  onPresetTap,
  canUndo = false,
  onUndo,
  hasValues = false,
  onClear,
}: PresetBarProps) {
  const [presets, setPresets] = useState<NumberPreset[]>([]);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');

  useEffect(() => {
    // 백업 복원 등 다른 곳에서 프리셋이 바뀌면 다시 읽는다.
    const reload = () => setPresets(loadPresets());
    reload();
    return subscribePresets(reload);
  }, []);

  const activeLabel =
    activePresetId === null
      ? null
      : (BUILTIN_LABEL[activePresetId] ?? presets.find((p) => p.id === activePresetId)?.name ?? null);

  /** 칩 탭 공통 처리. 활성 칩을 다시 탭하면 해제, 아니면 적용한다. */
  function tap(presetId: string, label: string, nextFixed: number[], nextExcluded: number[]) {
    if (activePresetId === presetId) {
      notify(`'${label}' 적용을 해제했습니다. 직전 상태로 돌아갔습니다.`);
    }
    if (onPresetTap) {
      onPresetTap(presetId, nextFixed, nextExcluded);
    } else {
      onApply(nextFixed, nextExcluded);
    }
  }

  function tapExclude(presetId: string, excludedNumbers: number[]) {
    const label = BUILTIN_LABEL[presetId];
    const nextFixed = fixed.filter((n) => !excludedNumbers.includes(n));
    // 해제할 때는 적용하지 않으므로 겹침 안내도 하지 않는다.
    if (activePresetId !== presetId && nextFixed.length !== fixed.length) {
      notify('제외수와 겹친 고정수 번호는 빼고 적용했습니다.');
    }
    tap(presetId, label, nextFixed, excludedNumbers);
  }

  function saveCurrent() {
    const result = addPreset(presets, { name, fixed, excluded });
    if (result.error) {
      notify(result.error);
      return;
    }
    setPresets(result.list);
    savePresets(result.list);
    setName('');
    setSaving(false);
    notify('프리셋을 저장했습니다.');
  }

  function deletePreset(id: string) {
    const next = removePreset(presets, id);
    setPresets(next);
    savePresets(next);
  }

  const chipActive = (id: string) => activePresetId === id;
  const idleChip = 'border-blue-300 bg-blue-50 text-blue-800';
  const activeChip = 'border-slate-900 bg-slate-900 text-white';

  return (
    <div className="space-y-2">
      <p className="text-sm font-bold text-slate-800">스마트 프리셋 (탭하면 바로 적용)</p>
      <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="스마트 프리셋">
        <button
          type="button"
          aria-pressed={chipActive(BUILTIN_PRESET_RECENT3)}
          onClick={() => tapExclude(BUILTIN_PRESET_RECENT3, recent3DrawsExclude(draws))}
          className={`${CHIP} ${chipActive(BUILTIN_PRESET_RECENT3) ? activeChip : idleChip}`}
        >
          {chipActive(BUILTIN_PRESET_RECENT3) && <span aria-hidden="true">✓</span>}
          최근 3회 번호 제외
        </button>
        <button
          type="button"
          aria-pressed={chipActive(BUILTIN_PRESET_TOP10)}
          onClick={() => tapExclude(BUILTIN_PRESET_TOP10, top10HotExclude(draws))}
          className={`${CHIP} ${chipActive(BUILTIN_PRESET_TOP10) ? activeChip : idleChip}`}
        >
          {chipActive(BUILTIN_PRESET_TOP10) && <span aria-hidden="true">✓</span>}
          최다 출현 Top10 제외
        </button>
        {presets.map((p) => {
          const active = chipActive(p.id);
          return (
            <span
              key={p.id}
              className={`${CHIP} pr-1 ${active ? activeChip : 'border-slate-300 bg-white text-slate-800'}`}
            >
              <button
                type="button"
                aria-pressed={active}
                onClick={() => tap(p.id, p.name, p.fixed, p.excluded)}
                className="inline-flex min-h-[44px] touch-manipulation items-center gap-1"
              >
                {active && <span aria-hidden="true">✓</span>}
                {p.name}
              </button>
              <button
                type="button"
                aria-label={`${p.name} 프리셋 삭제`}
                onClick={() => deletePreset(p.id)}
                className={`flex h-9 w-9 items-center justify-center rounded-full ${
                  active ? 'text-slate-300 hover:bg-white/10 hover:text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-rose-600'
                }`}
              >
                ✕
              </button>
            </span>
          );
        })}
      </div>

      {(activeLabel !== null || canUndo || hasValues) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" aria-live="polite" className="min-w-0 flex-1 text-xs text-slate-600">
            {activeLabel !== null ? `${activeLabel} 적용됨 · 다시 탭하면 해제` : ''}
          </p>
          <div className="flex shrink-0 flex-wrap gap-2">
            {canUndo && onUndo && <Button onClick={onUndo}>↩ 되돌리기</Button>}
            {hasValues && onClear && <Button onClick={onClear}>초기화</Button>}
          </div>
        </div>
      )}

      {saving ? (
        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-semibold text-slate-700">
            프리셋 이름 (최대 {PRESET_NAME_MAX}자)
            <input
              type="text"
              value={name}
              maxLength={PRESET_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              placeholder="예) 생일 피하기"
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base"
            />
          </label>
          <Button variant="primary" onClick={saveCurrent}>
            저장
          </Button>
          <Button onClick={() => setSaving(false)}>취소</Button>
        </div>
      ) : (
        <Button onClick={() => setSaving(true)} disabled={presets.length >= MAX_PRESETS}>
          현재 조건 프리셋 저장 ({presets.length}/{MAX_PRESETS})
        </Button>
      )}
    </div>
  );
}
