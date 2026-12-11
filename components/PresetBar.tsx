'use client';

import { useEffect, useState } from 'react';
import {
  addPreset,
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
  /** 프리셋을 적용한다. 고정수와 제외수가 겹치면 고정수에서 뺀다. */
  onApply: (fixed: number[], excluded: number[]) => void;
  notify: (message: string) => void;
}

const CHIP =
  'inline-flex min-h-[44px] shrink-0 snap-start items-center gap-1 rounded-full border px-4 text-sm font-semibold touch-manipulation transition';

/**
 * 고정수·제외수 스마트 프리셋 바. 모바일에서는 가로로 스와이프한다.
 * 내장 프리셋 2개(최근 3회 제외 · 최다 출현 Top10 제외)와 사용자 프리셋(최대 5개)을 보여 준다.
 */
export function PresetBar({ draws, fixed, excluded, onApply, notify }: PresetBarProps) {
  const [presets, setPresets] = useState<NumberPreset[]>([]);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');

  useEffect(() => {
    // 백업 복원 등 다른 곳에서 프리셋이 바뀌면 다시 읽는다.
    const reload = () => setPresets(loadPresets());
    reload();
    return subscribePresets(reload);
  }, []);

  function applyExclude(excludedNumbers: number[]) {
    const nextFixed = fixed.filter((n) => !excludedNumbers.includes(n));
    if (nextFixed.length !== fixed.length) notify('제외수와 겹친 고정수 번호는 빼고 적용했습니다.');
    onApply(nextFixed, excludedNumbers);
  }

  function applyCustom(preset: NumberPreset) {
    onApply(preset.fixed, preset.excluded);
    notify(`'${preset.name}' 프리셋을 적용했습니다.`);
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

  return (
    <div className="space-y-2">
      <p className="text-sm font-bold text-slate-800">스마트 프리셋 (탭하면 바로 적용)</p>
      <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="스마트 프리셋">
        <button
          type="button"
          onClick={() => applyExclude(recent3DrawsExclude(draws))}
          className={`${CHIP} border-blue-300 bg-blue-50 text-blue-800`}
        >
          최근 3회 번호 제외
        </button>
        <button
          type="button"
          onClick={() => applyExclude(top10HotExclude(draws))}
          className={`${CHIP} border-blue-300 bg-blue-50 text-blue-800`}
        >
          최다 출현 Top10 제외
        </button>
        {presets.map((p) => (
          <span key={p.id} className={`${CHIP} border-slate-300 bg-white pr-1 text-slate-800`}>
            <button type="button" onClick={() => applyCustom(p)} className="min-h-[44px] touch-manipulation">
              {p.name}
            </button>
            <button
              type="button"
              aria-label={`${p.name} 프리셋 삭제`}
              onClick={() => deletePreset(p.id)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-rose-600"
            >
              ✕
            </button>
          </span>
        ))}
      </div>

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
