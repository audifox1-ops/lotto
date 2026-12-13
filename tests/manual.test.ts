import { describe, expect, it } from 'vitest';
import {
  FAQ,
  GLOSSARY,
  ONBOARDING_KEY,
  QUICK_START_STEPS,
  REAL_WORLD_STEPS,
  SCREEN_GUIDE,
  TERM_HELP,
  searchGlossary,
  termHelp,
} from '../lib/manual/content';

describe('용어 사전 검색', () => {
  it('검색어가 비어 있으면 전체 용어를 돌려준다', () => {
    expect(searchGlossary('')).toHaveLength(GLOSSARY.length);
    expect(searchGlossary('   ')).toHaveLength(GLOSSARY.length);
  });

  it('용어 이름으로 찾는다 (대소문자 무시)', () => {
    const hits = searchGlossary('ANTI-CROWD');
    expect(hits.map((h) => h.term)).toContain('희소 점수 (Anti-Crowd)');
  });

  it('별칭으로도 찾는다 (예: 카이 → 카이제곱 검정)', () => {
    const hits = searchGlossary('카이');
    expect(hits.map((h) => h.term)).toContain('카이제곱(χ²) 무작위성 검정');
  });

  it('설명 본문 단어로도 찾는다', () => {
    const hits = searchGlossary('독립 추첨');
    expect(hits.length).toBeGreaterThan(0);
  });

  it('여러 단어는 모두 포함해야 맞는 것으로 본다', () => {
    const hits = searchGlossary('이월 이웃');
    expect(hits.map((h) => h.term)).toEqual(['이월수 & 이웃수']);
    expect(searchGlossary('이월 존재하지않는말')).toHaveLength(0);
  });

  it('일치하는 항목이 없으면 빈 배열', () => {
    expect(searchGlossary('zzz-없는-용어')).toEqual([]);
  });
});

describe('용어 사전 데이터 무결성', () => {
  it('용어 이름은 서로 달라야 하고, 한 줄 요약과 설명이 모두 있어야 한다', () => {
    const terms = GLOSSARY.map((g) => g.term);
    expect(new Set(terms).size).toBe(terms.length);
    for (const g of GLOSSARY) {
      expect(g.short.trim().length).toBeGreaterThan(0);
      expect(g.body.trim().length).toBeGreaterThan(0);
    }
  });

  it('스펙에 명시된 필수 용어가 모두 들어 있다', () => {
    const terms = GLOSSARY.map((g) => g.term);
    for (const required of [
      'AC값 (산술적 복잡도)',
      '희소 점수 (Anti-Crowd)',
      '미출현 주기 (Cold Number)',
      '이월수 & 이웃수',
      '마르코프 전이 확률',
      '카이제곱(χ²) 무작위성 검정',
      'Walk-Forward 백테스팅',
    ]) {
      expect(terms).toContain(required);
    }
  });

  it('툴팁 사전은 모든 용어를 포함하고 값이 용어의 한 줄 요약과 같다', () => {
    for (const g of GLOSSARY) {
      expect(TERM_HELP[g.term]).toBe(g.short);
    }
  });

  it('termHelp 는 모르는 용어에 빈 문자열을 돌려준다', () => {
    expect(termHelp('없는 용어')).toBe('');
    expect(termHelp('AC값 (산술적 복잡도)')).toBe(GLOSSARY[0].short);
  });

  it('AC값 설명은 7 이상 권장 같은 잘못된 기준을 말하지 않는다', () => {
    const ac = GLOSSARY.find((g) => g.term === 'AC값 (산술적 복잡도)')!;
    expect(ac.body).not.toMatch(/권장/);
  });

  it('희소 점수 설명에 70점 기준과 당첨 확률을 바꾸지 않는다는 점이 있다', () => {
    const score = GLOSSARY.find((g) => g.term === '희소 점수 (Anti-Crowd)')!;
    expect(score.short).toContain('70점');
    expect(score.body).toContain('당첨 확률');
  });
});

describe('온보딩·매뉴얼 구조', () => {
  it('첫 방문 키 이름은 고정 값이다', () => {
    expect(ONBOARDING_KEY).toBe('lotto_onboarding_dismissed');
  });

  it('퀵스타트는 정확히 3단계이고 순서가 1,2,3 이다', () => {
    expect(QUICK_START_STEPS.map((s) => s.step)).toEqual([1, 2, 3]);
    expect(QUICK_START_STEPS[0].title).toBe('예산 선택 & 자동 추천');
    expect(QUICK_START_STEPS[1].title).toBe('구매 번호 간편 등록');
    expect(QUICK_START_STEPS[2].title).toBe('추첨 후 자동 채점 & 학습');
  });

  it('상황별 실전 순서는 ①~④ 네 단계이다', () => {
    expect(REAL_WORLD_STEPS.map((s) => s.label)).toEqual(['①', '②', '③', '④']);
  });

  it('6대 핵심 화면 키는 탭 키 여섯 개와 정확히 일치한다', () => {
    expect(SCREEN_GUIDE.map((s) => s.key).sort()).toEqual(['dash', 'data', 'feedback', 'lab', 'reco', 'stores']);
    for (const s of SCREEN_GUIDE) {
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.purpose.length).toBeGreaterThan(0);
      expect(s.when.length).toBeGreaterThan(0);
    }
  });

  it('FAQ 는 최소 네 개이며 질문과 답이 모두 있다', () => {
    expect(FAQ.length).toBeGreaterThanOrEqual(4);
    for (const f of FAQ) {
      expect(f.question.trim().length).toBeGreaterThan(0);
      expect(f.answer.trim().length).toBeGreaterThan(0);
    }
  });

  it('FAQ 는 당첨 확률을 높이지 않는다는 점을 명시한다', () => {
    const probability = FAQ.find((f) => f.question.includes('당첨 확률'));
    expect(probability?.answer).toContain('독립 추첨');
  });
});
