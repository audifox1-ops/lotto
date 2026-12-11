/**
 * 추천 무결성 코드 (생성 시각 + 대상 회차 + 조합을 묶은 SHA-256 앞 10자리).
 *
 * 같은 입력이면 항상 같은 코드가 나온다. 저장해 둔 코드와 다시 계산한 코드를 비교하면
 * 조합이나 시각이 바뀌었는지 확인할 수 있다. 외부 공증(타임스탬프 서버)이 아니므로
 * "추첨 전에 만들었다"는 법적 증명이 아니라 변경 여부를 확인하는 용도다.
 */
import { KST_OFFSET_MS } from './countdown';

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** SHA-256 (UTF-8 입력). 동기 실행이며 외부 의존이 없다. 표준 벡터로 검증한다 (tests/notebookUpgrades.test.ts). */
export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLength);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(paddedLength - 4, bitLength >>> 0);

  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < paddedLength; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return H.map((v) => v.toString(16).padStart(8, '0')).join('');
}

export interface PickProof {
  /** '#' + 대문자 16진 10자리 */
  code: string;
  /** 생성 시각 (KST 표기) */
  createdAtKst: string;
  round: number;
  gameCount: number;
  /** 해시에 들어간 원문 (검증용으로 함께 보여 준다) */
  canonical: string;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 생성 시각을 KST 문자열로 바꾼다 (예: 2026-12-11 14:03:55 KST). */
export function formatKst(date: Date): string {
  const k = new Date(date.getTime() + KST_OFFSET_MS);
  return `${k.getUTCFullYear()}-${pad2(k.getUTCMonth() + 1)}-${pad2(k.getUTCDate())} ${pad2(k.getUTCHours())}:${pad2(k.getUTCMinutes())}:${pad2(k.getUTCSeconds())} KST`;
}

/**
 * 대상 회차, 생성 시각, 조합(게임별 오름차순, 게임 순서대로)을 묶어 무결성 코드를 만든다.
 * extraction(추출 회차 번호)을 넘기면 v2 형식을 쓴다: 생성 시각을 초 단위로 묶고 추출 번호를 함께 넣어,
 * 같은 조합이 같은 초에 다시 나와도 추출마다 새 코드가 나온다. 생략하면 기존 v1 형식 그대로다.
 */
export function buildPickProof(input: { round: number; games: number[][]; createdAt: Date; extraction?: number }): PickProof {
  const games = input.games.map((g) => [...g].sort((a, b) => a - b).join('-'));
  const canonical =
    input.extraction === undefined
      ? `lotto-quant|v1|${input.round}|${input.createdAt.toISOString()}|${games.join(',')}`
      : `lotto-quant|v2|${input.round}|${Math.floor(input.createdAt.getTime() / 1000)}|${input.extraction}|${games.join(',')}`;
  const code = `#${sha256Hex(canonical).slice(0, 10).toUpperCase()}`;
  return { code, createdAtKst: formatKst(input.createdAt), round: input.round, gameCount: games.length, canonical };
}
