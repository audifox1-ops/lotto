#!/usr/bin/env node
/**
 * 1등 배출 방식(자동·수동·반자동) 당첨자 수를 동행복권 회차 상세 페이지에서 모아
 * public/data/lotto_initial.tsv 에 채워 넣는 로컬 일괄 보강 CLI.
 *
 *   npm run enrich:wintypes -- [--from 1] [--to 1253] [--limit 50] [--force]
 *                              [--concurrency 4] [--delay 150] [--file <tsv 경로>]
 *
 * - 이미 세 값이 모두 채워진 회차는 건너뛴다 (이어받기). --force 면 전체를 다시 받는다.
 * - 동행복권 서버 부하를 줄이려고 동시 요청 수(기본 4)와 요청 간 지연(기본 150ms)을 둔다.
 * - 실패는 최대 2회 재시도한다. 끝까지 실패한 회차는 빈 칸으로 남고, 다음 실행 때 다시 시도한다.
 * - 저장은 임시 파일을 쓴 뒤 rename 하는 원자적 방식이며, 진행 중에도 주기적으로 저장한다.
 * - 출력 인코딩은 UTF-8 이다 (앱의 파서는 UTF-8 을 먼저 시도하므로 그대로 읽힌다).
 */
import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fetchWinTypeSafe, decodeWinTypeHtml, parseWinTypeFromHtml, winTypeUrl } from '../lib/lotto/winTypeHtml.mjs';

export const WIN_COLUMNS = ['autoWinners', 'manualWinners', 'semiAutoWinners'];
const ALIASES = {
  autoWinners: ['autoWinners', 'auto_winners', '자동'],
  manualWinners: ['manualWinners', 'manual_winners', '수동'],
  semiAutoWinners: ['semiAutoWinners', 'semi_auto_winners', '반자동'],
};
const ROUND_ALIASES = ['drwNo', '회차', 'round', '회차번호', '추첨회차'];
const norm = (s) => s.trim().replace(/[\s_-]+/g, '').toLowerCase();

/** TSV 텍스트(UTF-8 또는 EUC-KR)를 표 구조로 바꾼다. 빈 줄은 무시한다. */
export function parseTsv(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) throw new Error('TSV 파일이 비어 있습니다.');
  const header = lines[0].split('\t').map((h) => h.trim());
  const rows = lines.slice(1).map((line) => line.split('\t'));
  return { header, rows };
}

/** 배출 방식 컬럼이 없으면 헤더 끝에 추가하고, 모든 행에 빈 칸을 채운다. 기존 열의 순서는 그대로 둔다. */
export function ensureWinTypeColumns(table) {
  for (const col of WIN_COLUMNS) {
    const aliases = ALIASES[col].map(norm);
    const exists = table.header.some((h) => aliases.includes(norm(h)));
    if (!exists) {
      table.header.push(col);
      for (const row of table.rows) row.push('');
    }
  }
  return table;
}

/** 표에서 각 배출 방식 컬럼의 인덱스를 찾는다. */
export function winColumnIndexes(table) {
  const idx = {};
  for (const col of WIN_COLUMNS) {
    const aliases = ALIASES[col].map(norm);
    idx[col] = table.header.findIndex((h) => aliases.includes(norm(h)));
  }
  return idx;
}

/** 회차 번호 열의 인덱스. */
export function roundColumnIndex(table) {
  const aliases = ROUND_ALIASES.map(norm);
  const idx = table.header.findIndex((h) => aliases.includes(norm(h)));
  if (idx < 0) throw new Error('TSV 에서 회차 번호 열을 찾지 못했습니다.');
  return idx;
}

/**
 * 보강 대상 행을 고른다.
 * - 세 배출 방식 값이 모두 채워진 회차는 제외한다 (--force 면 포함).
 * - --from / --to 범위와 --limit 개수를 적용한다. 결과는 회차 오름차순.
 */
export function selectTargets(table, { from = -Infinity, to = Infinity, limit = Infinity, force = false } = {}) {
  const rIdx = roundColumnIndex(table);
  const wIdx = winColumnIndexes(table);
  const targets = [];
  table.rows.forEach((row, rowIndex) => {
    const round = Number(String(row[rIdx] ?? '').trim());
    if (!Number.isInteger(round) || round <= 0) return;
    if (round < from || round > to) return;
    const complete = WIN_COLUMNS.every((col) => String(row[wIdx[col]] ?? '').trim() !== '');
    if (complete && !force) return;
    targets.push({ round, rowIndex });
  });
  targets.sort((a, b) => a.round - b.round);
  return Number.isFinite(limit) ? targets.slice(0, limit) : targets;
}

/** 한 행에 배출 방식 값을 기록한다. 값이 없는 항목은 기존 값을 바꾸지 않는다. */
export function applyWinType(table, rowIndex, counts) {
  const wIdx = winColumnIndexes(table);
  const row = table.rows[rowIndex];
  let touched = false;
  for (const col of WIN_COLUMNS) {
    if (counts[col] === undefined) continue;
    row[wIdx[col]] = String(counts[col]);
    touched = true;
  }
  return touched;
}

/** 표를 TSV 텍스트로 되돌린다. */
export function serializeTsv(table) {
  const lines = [table.header.join('\t'), ...table.rows.map((row) => row.join('\t'))];
  return lines.join('\n') + '\n';
}

/** 임시 파일에 쓴 뒤 rename 한다. 쓰기 도중 끊겨도 원본이 깨지지 않는다. */
export async function writeAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, text, 'utf8');
  await rename(tmp, file);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 재시도 포함 조회. 값이 전혀 없으면(구조 변경·비공개 회차) 재시도하지 않는다. */
export async function fetchWithRetry(round, { retries = 2, delayMs = 500, fetchImpl = fetch } = {}) {
  let counts = {};
  for (let attempt = 0; attempt <= retries; attempt++) {
    counts = await fetchWinTypeSafe(round, { timeoutMs: 10000, fetchImpl });
    if (Object.keys(counts).length > 0) return { counts, ok: true };
    if (attempt < retries) await sleep(delayMs * (attempt + 1));
  }
  return { counts, ok: false };
}

function parseArgs(argv) {
  const opts = { from: -Infinity, to: Infinity, limit: Infinity, force: false, concurrency: 4, delay: 150, file: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--from') opts.from = Number(next());
    else if (a === '--to') opts.to = Number(next());
    else if (a === '--limit') opts.limit = Number(next());
    else if (a === '--force') opts.force = true;
    else if (a === '--concurrency') opts.concurrency = Math.max(1, Number(next()));
    else if (a === '--delay') opts.delay = Math.max(0, Number(next()));
    else if (a === '--file') opts.file = next();
    else throw new Error(`알 수 없는 옵션: ${a}`);
  }
  return opts;
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = opts.file ? path.resolve(opts.file) : path.join(here, '..', 'public', 'data', 'lotto_initial.tsv');

  const raw = await readFile(file);
  const text = decodeWinTypeHtml(new Uint8Array(raw));
  const table = ensureWinTypeColumns(parseTsv(text));
  const targets = selectTargets(table, opts);

  console.log(`대상 ${targets.length}개 회차 (동시 ${opts.concurrency}, 지연 ${opts.delay}ms) · ${path.relative(process.cwd(), file)}`);
  if (targets.length === 0) {
    console.log('보강할 회차가 없습니다. 이미 모두 채워져 있습니다. (전체 재수집은 --force)');
    // 열이 새로 추가된 경우에도 파일 구조는 갱신해 둔다.
    await writeAtomic(file, serializeTsv(table));
    return;
  }

  let done = 0;
  let filled = 0;
  let failed = 0;
  let cursor = 0;
  const failedRounds = [];

  const worker = async () => {
    while (cursor < targets.length) {
      const target = targets[cursor++];
      await sleep(opts.delay);
      const { counts, ok } = await fetchWithRetry(target.round);
      done += 1;
      if (ok && applyWinType(table, target.rowIndex, counts)) {
        filled += 1;
      } else {
        failed += 1;
        failedRounds.push(target.round);
      }
      if (done % 25 === 0) {
        await writeAtomic(file, serializeTsv(table));
      }
      if (done % 20 === 0 || done === targets.length) {
        console.log(`[${done}/${targets.length}] 채움 ${filled} · 실패/비공개 ${failed} (최근 ${target.round}회)`);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(opts.concurrency, targets.length) }, () => worker()));
  await writeAtomic(file, serializeTsv(table));

  console.log(`완료: 채움 ${filled}개, 실패/비공개 ${failed}개.`);
  if (failedRounds.length > 0) {
    const sample = failedRounds.slice(0, 20).join(', ');
    console.log(`빈 칸으로 남은 회차(일부): ${sample}${failedRounds.length > 20 ? ' …' : ''}`);
    console.log('같은 명령을 다시 실행하면 빈 칸만 이어서 채웁니다.');
  }
}

// 파일을 직접 실행했을 때만 보강을 시작한다 (테스트에서 함수만 가져다 쓸 수 있도록).
const invokedDirectly = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (invokedDirectly) {
  main().catch((e) => {
    console.error(`보강 중단: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
  });
}

export { parseWinTypeFromHtml, winTypeUrl };
