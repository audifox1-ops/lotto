"""핵심 로직 검증: 컬럼 매핑, 정규화, 통계, AC값, 추천 엔진, 제약 조건, 무한 루프 방지."""

from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import lotto_engine as app  # noqa: E402
from lotto_engine import (  # noqa: E402
    ColumnMappingError,
    ConstraintError,
    CleaningReport,
    FilterConfig,
    LottoDataLoader,
    LottoStatistics,
    ModeParams,
    RecommendationEngine,
    ac_value,
    generate_demo_tsv,
    validate_constraints,
)


# ---------------------------------------------------------------------------
# 픽스처
# ---------------------------------------------------------------------------
@pytest.fixture(scope="module")
def demo_draws() -> pd.DataFrame:
    data = generate_demo_tsv(n_draws=200, seed=7)
    df, _ = LottoDataLoader.load(data, "demo.tsv")
    return df


def _standard_frame(rows: list[tuple]) -> pd.DataFrame:
    """(회차, 날짜, n1..n6, bonus) 튜플 목록 -> 표준 컬럼 DataFrame (문자열 dtype)."""
    cols = ["회차", "drwNoDate", "n1", "n2", "n3", "n4", "n5", "n6", "bonus"]
    return pd.DataFrame(rows, columns=cols).astype(object)


# ---------------------------------------------------------------------------
# 1. 컬럼 매핑 / 정규화 / 내림차순 처리
# ---------------------------------------------------------------------------
def test_alias_columns_are_mapped_to_standard_names():
    raw_columns = ["Round", "Date", "No1", "No2", "No3", "No4", "No5", "No6", "보너스"]
    mapping = LottoDataLoader.resolve_mapping(raw_columns)
    assert mapping["회차"] == "Round"
    assert mapping["drwNoDate"] == "Date"
    assert mapping["n1"] == "No1" and mapping["n6"] == "No6"
    assert mapping["bonus"] == "보너스"


def test_korean_numbered_columns_are_mapped():
    raw_columns = ["회차", "추첨일", "번호1", "번호2", "번호3", "번호4", "번호5", "번호6", "보너스번호"]
    mapping = LottoDataLoader.resolve_mapping(raw_columns)
    assert len(mapping) == 9


def test_missing_required_column_raises_with_list():
    with pytest.raises(ColumnMappingError) as excinfo:
        LottoDataLoader.resolve_mapping(["회차", "n1", "n2", "n3", "n4", "n5", "n6"])
    assert "bonus" in excinfo.value.missing


def test_manual_mapping_overrides_and_fills_missing():
    raw_columns = ["회차", "n1", "n2", "n3", "n4", "n5", "n6", "xyz"]
    mapping = LottoDataLoader.resolve_mapping(raw_columns, manual={"bonus": "xyz"})
    assert mapping["bonus"] == "xyz"


def test_descending_input_is_sorted_ascending_and_numbers_sorted():
    rows = [
        (1253, "2026-12-05", 6, 12, 16, 20, 32, 41, 18),
        (1252, "2026-11-28", 9, 19, 23, 28, 33, 44, 43),
        (1251, "2026-11-21", 14, 18, 19, 29, 40, 45, 1),
    ]
    df = _standard_frame(rows)
    clean, report = LottoDataLoader.clean(df, CleaningReport())
    assert list(clean["회차"]) == [1251, 1252, 1253]
    assert report.valid_rows == 3


def test_tsv_bytes_with_scientific_amounts_are_parsed():
    text = (
        "회차\tdrwNoDate\tn1\tn2\tn3\tn4\tn5\tn6\tbonus\ttotSellamnt\n"
        "2\t2002-12-14\t1\t2\t3\t4\t5\t6\t7\t1.15132E+11\n"
        "1\t2002-12-07\t8\t9\t10\t11\t12\t13\t14\t\n"
    )
    df, report = LottoDataLoader.load(text.encode("utf-8"), "data.tsv")
    assert list(df["회차"]) == [1, 2]
    assert df.loc[df["회차"] == 2, "totSellamnt"].iloc[0] == pytest.approx(1.15132e11)
    assert pd.isna(df.loc[df["회차"] == 1, "totSellamnt"].iloc[0])


def test_cp949_encoded_file_is_decoded():
    text = "회차\tdrwNoDate\tn1\tn2\tn3\tn4\tn5\tn6\tbonus\n1\t2002-12-07\t1\t2\t3\t4\t5\t6\t7\n"
    df, report = LottoDataLoader.load(text.encode("cp949"), "legacy.tsv")
    assert report.encoding == "cp949"
    assert len(df) == 1


def test_invalid_rows_are_dropped_with_reasons():
    rows = [
        (1, "2020-01-01", 1, 2, 3, 4, 5, 6, 7),  # 정상
        (2, "2020-01-08", 1, 2, 3, 4, 5, 6, 7),  # 회차 중복
        (3, "2020-01-15", 1, 1, 3, 4, 5, 6, 7),  # 본번호 중복
        (4, "2020-01-22", 1, 2, 3, 4, 5, 46, 7),  # 범위 초과
        (5, "2020-01-29", 1, 2, 3, 4, 5, 6, 6),  # 보너스 중복
        (6, "2020-02-05", 1, 2, 3, 4, 5, None, 7),  # 결측
    ]
    df = _standard_frame(rows)
    df.loc[1, "회차"] = 1  # 1회차 중복 생성
    clean, report = LottoDataLoader.clean(df, CleaningReport())
    assert report.valid_rows == 1
    assert report.dropped["회차 중복"] == 1
    assert report.dropped["본번호 중복"] == 1
    assert report.dropped["보너스 번호가 본번호와 중복"] == 1
    assert any("범위" in key for key in report.dropped)
    assert any("결측" in key for key in report.dropped)


def test_empty_after_cleaning_raises():
    df = _standard_frame([(1, "2020-01-01", 1, 1, 2, 3, 4, 5, 6)])
    with pytest.raises(app.DataFormatError):
        LottoDataLoader.clean(df, CleaningReport())


# ---------------------------------------------------------------------------
# 2. AC값 / 통계
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "numbers, expected",
    [
        ([1, 2, 3, 4, 5, 6], 0),  # 차이 {1..5} -> U=5 -> AC=0
        ([1, 2, 4, 7, 11, 16], 7),  # U=12 -> AC=7
        ([1, 2, 3, 4, 5, 45], 4),  # U=9 -> AC=4
    ],
)
def test_ac_value_known_vectors(numbers, expected):
    assert ac_value(numbers) == expected


def test_ac_value_order_independent():
    assert ac_value([16, 1, 11, 7, 2, 4]) == ac_value([1, 2, 4, 7, 11, 16])


def test_frequency_and_bonus_toggle(demo_draws):
    stats = LottoStatistics(demo_draws)
    main_only = stats.frequency(False)
    with_bonus = stats.frequency(True)
    assert main_only.sum() == stats.n * 6
    assert with_bonus.sum() == stats.n * 7


def test_gap_since_last_is_zero_for_latest_draw(demo_draws):
    stats = LottoStatistics(demo_draws)
    gap = stats.gap_since_last(False)
    latest = stats.main[-1]
    assert all(gap.loc[int(n)] == 0 for n in latest)


def test_absent_in_recent_matches_gap(demo_draws):
    stats = LottoStatistics(demo_draws)
    absent = stats.absent_in_recent(10, False)
    gap = stats.gap_since_last(False)
    assert all(gap.loc[n] >= 10 for n in absent)


def test_sum_band_and_pattern_tables(demo_draws):
    stats = LottoStatistics(demo_draws)
    sums = stats.sum_stats()
    assert sums.lower < sums.mean < sums.upper
    assert stats.odd_even_distribution()["횟수"].sum() == stats.n
    assert stats.low_high_distribution()["횟수"].sum() == stats.n
    assert stats.consecutive_distribution()["횟수"].sum() == stats.n
    assert stats.ac_distribution()["횟수"].sum() == stats.n
    assert stats.last_digit_distribution()["출현횟수"].sum() == stats.n * 6


# ---------------------------------------------------------------------------
# 3. 제약 조건
# ---------------------------------------------------------------------------
def test_constraint_validation_catches_conflicts():
    assert validate_constraints([1, 2], [3]) == []
    assert any("겹칩니다" in e for e in validate_constraints([5], [5]))
    assert any("고정수는" in e for e in validate_constraints([1, 2, 3, 4, 5, 6], []))
    assert any("제외수는" in e for e in validate_constraints([], list(range(1, 40))))
    assert any("중복" in e for e in validate_constraints([1, 1], []))
    assert any("범위" in e for e in validate_constraints([0], []))


# ---------------------------------------------------------------------------
# 4. 추천 엔진: 모드별 형식 보장 / 제약 준수 / 무한 루프 방지
# ---------------------------------------------------------------------------
def _assert_valid_combo(numbers: tuple[int, ...]):
    assert len(numbers) == 6
    assert len(set(numbers)) == 6
    assert list(numbers) == sorted(numbers)
    assert all(app.NUM_MIN <= n <= app.NUM_MAX for n in numbers)


@pytest.mark.parametrize("mode", ["A", "B", "C"])
@pytest.mark.parametrize("n_games", [1, 5, 10])
def test_modes_produce_valid_unique_sorted_combos(demo_draws, mode, n_games):
    engine = RecommendationEngine(demo_draws, seed=1)
    results = engine.generate(mode, n_games, ModeParams())
    assert len(results) == n_games
    for r in results:
        _assert_valid_combo(r.numbers)
    assert len({r.numbers for r in results}) == n_games  # 게임 간 중복 없음


def test_fixed_included_and_excluded_respected(demo_draws):
    engine = RecommendationEngine(demo_draws, seed=3)
    fixed, excluded = [7, 13], [1, 2, 3, 4, 5, 6, 8, 9]
    for mode in ("A", "B", "C"):
        for r in engine.generate(mode, 10, fixed=fixed, excluded=excluded, max_iter=2000):
            _assert_valid_combo(r.numbers)
            assert set(fixed) <= set(r.numbers)
            assert not set(excluded) & set(r.numbers)


def test_impossible_filters_terminate_and_relax(demo_draws):
    engine = RecommendationEngine(demo_draws, seed=5)
    impossible = FilterConfig(sum_range=(0, 1), odd_range=(0, 0), low_range=(6, 6), min_ac=10, max_consecutive_pairs=0)
    start = time.perf_counter()
    results = engine.generate("A", 3, filters=impossible, max_iter=200)
    elapsed = time.perf_counter() - start
    assert elapsed < 20
    assert len(results) == 3
    for r in results:
        _assert_valid_combo(r.numbers)
        assert r.relax_level >= 1  # 엄격 필터는 실패하고 완화 단계에서 통과
        assert r.attempts <= 200 * len(impossible.relaxation_levels())


def test_default_filters_pass_for_normal_generation(demo_draws):
    engine = RecommendationEngine(demo_draws, seed=11)
    results = engine.generate("B", 5, max_iter=10_000)
    assert all(r.ok for r in results)
    assert all(r.relax_level == 0 for r in results)


def test_conflicting_constraints_raise(demo_draws):
    engine = RecommendationEngine(demo_draws, seed=2)
    with pytest.raises(ConstraintError):
        engine.generate("A", 1, fixed=[5], excluded=[5])


def test_markov_weights_are_normalized_distribution(demo_draws):
    engine = RecommendationEngine(demo_draws, seed=4)
    log_w = engine.log_weights("C", ModeParams(smoothing=1.0, similarity_boost=1.0))
    probs = np.exp(log_w)
    assert probs.shape == (45,)
    assert probs.sum() == pytest.approx(1.0, rel=1e-9)


def test_cold_mode_favours_longer_absence(demo_draws):
    engine = RecommendationEngine(demo_draws, seed=6)
    log_w = engine.log_weights("B", ModeParams(cold_scheme="exp", cold_tau=5.0))
    gap = engine.stats.gap_since_last(False).to_numpy()
    assert np.argmax(log_w) == np.argmax(gap)


def test_filter_violations_reported():
    cfg = FilterConfig(sum_range=(100, 150), odd_range=(1, 5), low_range=(1, 5), min_ac=7, max_consecutive_pairs=2)
    bad = (1, 2, 3, 4, 5, 6)
    reasons = cfg.violations(bad)
    assert any("합계" in r for r in reasons)
    assert any("AC" in r for r in reasons)
    assert any("연번" in r for r in reasons)


def test_export_text_contains_all_games(demo_draws):
    engine = RecommendationEngine(demo_draws, seed=9)
    results = engine.generate("A", 3)
    text = app.results_to_text(results)
    assert text.count("게임 ") == 3


def test_excel_export_roundtrip(demo_draws):
    engine = RecommendationEngine(demo_draws, seed=9)
    df = app.results_to_dataframe(engine.generate("C", 4))
    data = app.results_to_excel_bytes(df)
    back = pd.read_excel(__import__("io").BytesIO(data))
    assert len(back) == 4
    assert {"번호1", "번호6", "AC"} <= set(back.columns)
