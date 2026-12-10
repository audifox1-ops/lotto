/** 재현 가능한 난수 생성기 (mulberry32) 와 Gumbel 노이즈. */

export type Rng = () => number;

/** seed 가 같으면 같은 수열을 돌려준다. 반환값은 [0, 1). */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function defaultSeed(): number {
  return Math.floor(Math.random() * 4294967296);
}

/** Gumbel(0,1) 노이즈. log 가중치와 더해 상위 k개를 고르면 비복원 가중 추출이 된다. */
export function gumbel(rng: Rng): number {
  let u = rng();
  while (u <= 0 || u >= 1) u = rng();
  return -Math.log(-Math.log(u));
}
