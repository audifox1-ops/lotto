"""
로또 6/45 계산 엔진 (화면 비의존 모듈).

모듈 구성
- LottoDataLoader      : 파일 파싱(xlsx/csv/tsv/txt), 컬럼 자동 매핑, 데이터 검증·정규화
- LottoStatistics      : 출현 빈도, 미출현 주기, 홀짝/고저/합계/연번/끝수/AC값 분석
- FilterConfig         : 조합 필터 규칙 및 단계적 완화
- RecommendationEngine : 모드 A(통계 가중치), B(역발상 Cold), C(마르코프 전이) 추천
- 내보내기 / 데모 데이터 함수

웹 API(api/index.py)가 이 모듈을 사용한다.
"""

from __future__ import annotations

import io
import math
import re
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Mapping, Optional, Sequence

import numpy as np
import pandas as pd


# ---------------------------------------------------------------------------
# 상수
# ---------------------------------------------------------------------------
NUM_MIN = 1
NUM_MAX = 45
PICK_COUNT = 6
LOW_CUTOFF = 22  # 1~22 저번호, 23~45 고번호
MAX_FIXED = 5  # 고정수 최대 개수
MAX_EXCLUDED = 38  # 제외수는 39개 미만
DEFAULT_MAX_ITER = 10_000
DEFAULT_AC_MIN = 7
DEFAULT_CONSEC_MAX = 2
SUPPORTED_SUFFIXES = (".xlsx", ".xlsm", ".csv", ".tsv", ".txt")
NUMBERS = np.arange(NUM_MIN, NUM_MAX + 1)

ROUND_COL = "회차"
DATE_COL = "drwNoDate"
MAIN_COLS = [f"n{i}" for i in range(1, PICK_COUNT + 1)]
BONUS_COL = "bonus"
REQUIRED_COLS = [ROUND_COL, *MAIN_COLS, BONUS_COL]

_PRIZE_RANKS = (("first", "1등"), ("second", "2등"), ("third", "3등"), ("fourth", "4등"), ("fifth", "5등"))
PRIZE_COLS = tuple(f"{rank}{suffix}" for rank, _ in _PRIZE_RANKS for suffix in ("Winamnt", "PrzwnerCo"))
AMOUNT_COLS = (*PRIZE_COLS, "totSellamnt")
OPTIONAL_COLS = (DATE_COL, *AMOUNT_COLS)
ALL_STD_COLS = frozenset((*REQUIRED_COLS, *OPTIONAL_COLS))

COLUMN_ALIASES: dict[str, tuple[str, ...]] = {
    ROUND_COL: ("round", "drwNo", "회차번호", "추첨회차", "회"),
    DATE_COL: ("날짜", "추첨일", "추첨일자", "date", "drwDate", "drawDate"),
    BONUS_COL: ("보너스", "보너스번호", "bnusNo", "bonusNo"),
    "totSellamnt": ("총판매금액", "totSell", "totalSales"),
}
for _rank, _kr in _PRIZE_RANKS:
    COLUMN_ALIASES[f"{_rank}Winamnt"] = (f"{_kr}당첨금",)
    COLUMN_ALIASES[f"{_rank}PrzwnerCo"] = (f"{_kr}당첨자수",)
for _i in range(1, PICK_COUNT + 1):
    COLUMN_ALIASES[f"n{_i}"] = (f"No{_i}", f"번호{_i}", f"num{_i}", f"{_i}번")


def _norm(name: object) -> str:
    """컬럼명 비교용 정규화: 공백/밑줄/하이픈 제거, 소문자화."""
    return re.sub(r"[\s_\-]+", "", str(name).strip()).lower()


_ALIAS_LOOKUP: dict[str, str] = {}
for _std in ALL_STD_COLS:
    _ALIAS_LOOKUP[_norm(_std)] = _std
for _std, _aliases in COLUMN_ALIASES.items():
    for _alias in _aliases:
        _ALIAS_LOOKUP.setdefault(_norm(_alias), _std)

MODE_LABELS = {
    "A": "A. 통계 가중치 밸런스",
    "B": "B. 역발상(Cold Number)",
    "C": "C. 마르코프 전이 확률",
}


# ---------------------------------------------------------------------------
# 예외
# ---------------------------------------------------------------------------
class LottoError(ValueError):
    """앱에서 발생하는 사용자 안내용 기본 예외."""


class DataFormatError(LottoError):
    """파일 형식·인코딩·내용이 잘못된 경우."""


class ColumnMappingError(LottoError):
    """필수 컬럼을 자동으로 찾지 못한 경우."""

    def __init__(self, missing: Sequence[str], columns: Sequence[str]):
        self.missing = list(missing)
        self.columns = [str(c) for c in columns]
        super().__init__(f"필수 컬럼을 찾지 못했습니다: {', '.join(self.missing)}")


class ConstraintError(LottoError):
    """고정수/제외수 조건이 모순되거나 범위를 벗어난 경우."""


# ---------------------------------------------------------------------------
# 데이터 로더
# ---------------------------------------------------------------------------
@dataclass
class CleaningReport:
    source_rows: int = 0
    valid_rows: int = 0
    dropped: dict[str, int] = field(default_factory=dict)
    column_mapping: dict[str, str] = field(default_factory=dict)  # 표준명 -> 원본 컬럼명
    encoding: str = ""
    separator: str = ""


def to_number(series: pd.Series) -> pd.Series:
    """과학적 표기법, 천 단위 콤마, 빈 값을 안전하게 실수로 변환한다."""
    if not pd.api.types.is_numeric_dtype(series):
        cleaned = series.astype(str).str.replace(",", "", regex=False).str.strip()
        cleaned = cleaned.replace({"": np.nan, "nan": np.nan, "NaN": np.nan, "None": np.nan, "-": np.nan})
        series = cleaned
    return pd.to_numeric(series, errors="coerce").astype(float)


def _decode(data: bytes) -> tuple[str, str]:
    for encoding in ("utf-8-sig", "cp949", "euc-kr"):
        try:
            return data.decode(encoding), encoding
        except UnicodeDecodeError:
            continue
    raise DataFormatError("텍스트 인코딩을 판별할 수 없습니다 (UTF-8 / CP949 / EUC-KR 중 해당 없음).")


def _detect_separator(text: str) -> str:
    first_line = next((line for line in text.splitlines() if line.strip()), "")
    counts = {sep: first_line.count(sep) for sep in ("\t", ",", ";", "|")}
    sep, count = max(counts.items(), key=lambda kv: kv[1])
    return sep if count > 0 else ","


class LottoDataLoader:
    """파일을 읽어 표준 스키마의 정제된 DataFrame을 만든다."""

    @classmethod
    def load(
        cls,
        data: bytes,
        filename: str,
        manual_mapping: Optional[Mapping[str, str]] = None,
    ) -> tuple[pd.DataFrame, CleaningReport]:
        report = CleaningReport()
        raw, report.encoding, report.separator = cls._read_raw(data, filename)
        raw.columns = [str(c).strip() for c in raw.columns]
        raw = raw.loc[:, ~raw.columns.duplicated()]
        mapping = cls.resolve_mapping(list(raw.columns), manual_mapping)
        report.column_mapping = dict(mapping)
        standardized = pd.DataFrame({std: raw[orig].reset_index(drop=True) for std, orig in mapping.items()})
        return cls.clean(standardized, report)

    @staticmethod
    def _read_raw(data: bytes, filename: str) -> tuple[pd.DataFrame, str, str]:
        suffix = Path(filename).suffix.lower()
        if suffix not in SUPPORTED_SUFFIXES:
            raise DataFormatError(f"지원하지 않는 파일 형식입니다: {suffix or '(확장자 없음)'}")
        if suffix in (".xlsx", ".xlsm"):
            try:
                frame = pd.read_excel(io.BytesIO(data), engine="openpyxl", dtype=object)
            except Exception as exc:  # openpyxl 예외 종류가 다양함
                raise DataFormatError(f"엑셀 파일을 읽을 수 없습니다: {exc}") from exc
            if frame.empty:
                raise DataFormatError("엑셀 파일에 데이터 행이 없습니다.")
            return frame, "xlsx", "-"
        text, encoding = _decode(data)
        separator = _detect_separator(text)
        try:
            frame = pd.read_csv(io.StringIO(text), sep=separator, dtype=object, skip_blank_lines=True)
        except Exception as exc:
            raise DataFormatError(f"텍스트 파일을 파싱할 수 없습니다: {exc}") from exc
        if frame.empty:
            raise DataFormatError("데이터 행이 없습니다.")
        separator_name = {"\t": "TAB", ",": "COMMA", ";": "SEMICOLON", "|": "PIPE"}.get(separator, separator)
        return frame, encoding, separator_name

    @staticmethod
    def resolve_mapping(columns: Sequence[str], manual: Optional[Mapping[str, str]] = None) -> dict[str, str]:
        """표준 컬럼명 -> 원본 컬럼명 매핑을 만든다. 수동 지정이 자동 매핑보다 우선한다."""
        std_to_orig: dict[str, str] = {}
        for col in columns:
            std = _ALIAS_LOOKUP.get(_norm(col))
            if std is not None and std not in std_to_orig:
                std_to_orig[std] = col
        if manual:
            for std, orig in manual.items():
                if std in ALL_STD_COLS and orig in columns:
                    std_to_orig[std] = orig
        missing = [col for col in REQUIRED_COLS if col not in std_to_orig]
        if missing:
            raise ColumnMappingError(missing, columns)
        return {std: orig for std, orig in std_to_orig.items() if std in ALL_STD_COLS}

    @staticmethod
    def clean(df: pd.DataFrame, report: CleaningReport) -> tuple[pd.DataFrame, CleaningReport]:
        """결측·범위·중복 검증 후 회차 오름차순으로 정렬한다. 탈락 사유는 report에 집계한다."""
        report.source_rows = len(df)
        round_v = to_number(df[ROUND_COL]).to_numpy()
        main_raw = np.column_stack([to_number(df[c]).to_numpy() for c in MAIN_COLS])
        bonus_v = to_number(df[BONUS_COL]).to_numpy()

        main_safe = np.nan_to_num(main_raw, nan=0.0)
        round_safe = np.nan_to_num(round_v, nan=0.0)
        bonus_safe = np.nan_to_num(bonus_v, nan=0.0)

        n = len(df)
        pending = np.ones(n, dtype=bool)
        report.dropped = {}

        def apply(bad: np.ndarray, reason: str) -> None:
            hit = bad & pending
            if hit.any():
                report.dropped[reason] = report.dropped.get(reason, 0) + int(hit.sum())
            pending[:] = pending & ~bad

        apply(np.isnan(round_v) | np.isnan(main_raw).any(axis=1) | np.isnan(bonus_v), "결측치 또는 숫자가 아닌 값")
        apply(
            (round_safe != np.floor(round_safe))
            | (main_safe != np.floor(main_safe)).any(axis=1)
            | (bonus_safe != np.floor(bonus_safe)),
            "정수가 아닌 값",
        )
        apply(
            (round_safe <= 0)
            | (main_safe < NUM_MIN).any(axis=1)
            | (main_safe > NUM_MAX).any(axis=1)
            | (bonus_safe < NUM_MIN)
            | (bonus_safe > NUM_MAX),
            f"번호 범위 초과 (1~{NUM_MAX} 아님)",
        )
        apply((np.diff(np.sort(main_safe, axis=1), axis=1) == 0).any(axis=1), "본번호 중복")
        apply((main_safe == bonus_safe[:, None]).any(axis=1), "보너스 번호가 본번호와 중복")

        round_for_dup = np.where(pending, round_safe, -np.arange(1, n + 1, dtype=float))
        apply(pd.Series(round_for_dup).duplicated(keep="first").to_numpy(), "회차 중복")

        if not pending.any():
            raise DataFormatError("유효한 행이 없습니다. 컬럼 매핑과 데이터 값을 확인하세요.")

        out = pd.DataFrame(
            {
                ROUND_COL: round_safe[pending].astype(int),
                BONUS_COL: bonus_safe[pending].astype(int),
            }
        )
        sorted_main = np.sort(main_safe[pending], axis=1).astype(int)
        for i, col in enumerate(MAIN_COLS):
            out[col] = sorted_main[:, i]
        if DATE_COL in df.columns:
            dates = pd.to_datetime(df[DATE_COL], errors="coerce")
            out[DATE_COL] = dates.to_numpy()[pending]
        for col in AMOUNT_COLS:
            if col in df.columns:
                out[col] = to_number(df[col]).to_numpy()[pending]

        out = out.sort_values(ROUND_COL, kind="stable").reset_index(drop=True)
        report.valid_rows = len(out)
        return out, report


# ---------------------------------------------------------------------------
# 조합 단위 지표
# ---------------------------------------------------------------------------
def ac_value(numbers: Sequence[int]) -> int:
    """산술적 복잡도 AC = (모든 쌍 차이의 고유값 개수 U) - (6 - 1)."""
    nums = sorted(int(x) for x in numbers)
    diffs = {b - a for i, a in enumerate(nums) for b in nums[i + 1 :]}
    return len(diffs) - (len(nums) - 1)


def consecutive_pairs(numbers: Sequence[int]) -> int:
    nums = sorted(int(x) for x in numbers)
    return sum(1 for a, b in zip(nums, nums[1:]) if b - a == 1)


def odd_count(numbers: Sequence[int]) -> int:
    return sum(1 for x in numbers if int(x) % 2 == 1)


def low_count(numbers: Sequence[int]) -> int:
    return sum(1 for x in numbers if int(x) <= LOW_CUTOFF)


def ball_color(number: int) -> str:
    """로또 공식 색상 구간."""
    if number <= 10:
        return "#fbc400"
    if number <= 20:
        return "#69c8f2"
    if number <= 30:
        return "#ff7272"
    if number <= 40:
        return "#aaaaaa"
    return "#b0d840"


def game_metrics(numbers: Sequence[int]) -> dict[str, int]:
    nums = sorted(int(x) for x in numbers)
    odd = odd_count(nums)
    return {
        "합계": sum(nums),
        "홀수": odd,
        "짝수": PICK_COUNT - odd,
        "저번호": low_count(nums),
        "고번호": PICK_COUNT - low_count(nums),
        "AC": ac_value(nums),
        "연번쌍": consecutive_pairs(nums),
    }


# ---------------------------------------------------------------------------
# 통계 분석
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class SumStats:
    mean: float
    std: float
    lower: float  # μ - σ
    upper: float  # μ + σ
    p10: float
    p90: float
    within_ratio: float  # μ±σ 구간에 든 회차 비율(%)
    series: np.ndarray


def _count_table(values: np.ndarray, categories: Sequence[int], labeler) -> pd.DataFrame:
    counts = pd.Series(values).value_counts()
    total = len(values)
    rows = []
    for cat in categories:
        count = int(counts.get(cat, 0))
        rows.append(
            {
                "구분": labeler(cat),
                "횟수": count,
                "비율(%)": round(count / total * 100, 2) if total else 0.0,
            }
        )
    return pd.DataFrame(rows)


class LottoStatistics:
    """주어진 회차 구간의 데이터에 대한 통계 지표를 계산한다. 시계열 순서는 회차 오름차순."""

    def __init__(self, draws: pd.DataFrame):
        if draws.empty:
            raise DataFormatError("분석할 회차가 없습니다.")
        self.draws = draws.sort_values(ROUND_COL).reset_index(drop=True)
        self.n = len(self.draws)
        self.main = np.sort(self.draws[MAIN_COLS].to_numpy(dtype=int), axis=1)
        self.bonus = self.draws[BONUS_COL].to_numpy(dtype=int)

    def indicator(self, include_bonus: bool = False) -> np.ndarray:
        """(회차 수 × 45) 0/1 행렬. 열 j는 번호 j+1을 뜻한다."""
        mat = np.zeros((self.n, NUM_MAX), dtype=int)
        rows = np.arange(self.n)
        mat[rows[:, None], self.main - 1] = 1
        if include_bonus:
            mat[rows, self.bonus - 1] = 1
        return mat

    def frequency(self, include_bonus: bool = False) -> pd.Series:
        return pd.Series(self.indicator(include_bonus).sum(axis=0), index=NUMBERS, name="출현횟수")

    def frequency_table(self, include_bonus: bool = False) -> pd.DataFrame:
        freq = self.frequency(include_bonus)
        table = pd.DataFrame({"번호": freq.index, "출현횟수": freq.to_numpy()})
        table["출현률(%)"] = (table["출현횟수"] / self.n * 100).round(2)
        return table

    def gap_since_last(self, include_bonus: bool = False) -> pd.Series:
        """번호별 마지막 출현 이후 경과 회차 수. 최신 회차에 나왔으면 0, 분석 구간에 없으면 n."""
        mat = self.indicator(include_bonus)
        last_idx = np.where(mat == 1, np.arange(self.n)[:, None], -1).max(axis=0)
        gap = (self.n - 1) - last_idx
        return pd.Series(gap, index=NUMBERS, name="미출현회차")

    def absent_in_recent(self, last_n: int, include_bonus: bool = False) -> list[int]:
        window = self.indicator(include_bonus)[-min(max(last_n, 1), self.n) :]
        seen = window.sum(axis=0)
        return [int(x) for x in NUMBERS[seen == 0]]

    def odd_even_distribution(self) -> pd.DataFrame:
        odd = (self.main % 2 == 1).sum(axis=1)
        return _count_table(odd, range(PICK_COUNT + 1), lambda k: f"홀{k}:짝{PICK_COUNT - k}")

    def low_high_distribution(self) -> pd.DataFrame:
        low = (self.main <= LOW_CUTOFF).sum(axis=1)
        return _count_table(low, range(PICK_COUNT + 1), lambda k: f"저{k}:고{PICK_COUNT - k}")

    def sum_stats(self) -> SumStats:
        sums = self.main.sum(axis=1).astype(float)
        mean = float(sums.mean())
        std = float(sums.std(ddof=0))
        lower, upper = mean - std, mean + std
        within = float(((sums >= lower) & (sums <= upper)).mean() * 100)
        return SumStats(
            mean=mean,
            std=std,
            lower=lower,
            upper=upper,
            p10=float(np.percentile(sums, 10)),
            p90=float(np.percentile(sums, 90)),
            within_ratio=within,
            series=sums,
        )

    def consecutive_distribution(self) -> pd.DataFrame:
        pairs = (np.diff(self.main, axis=1) == 1).sum(axis=1)
        labels = {0: "0쌍", 1: "1쌍", 2: "2쌍 이상"}
        return _count_table(np.minimum(pairs, 2), [0, 1, 2], labels.get)

    def last_digit_distribution(self) -> pd.DataFrame:
        counts = np.bincount((self.main % 10).ravel(), minlength=10)
        return pd.DataFrame({"끝수": list(range(10)), "출현횟수": counts})

    def same_last_digit_ratio(self) -> float:
        digits = np.sort(self.main % 10, axis=1)
        return float((np.diff(digits, axis=1) == 0).any(axis=1).mean() * 100)

    def ac_values(self) -> np.ndarray:
        return np.array([ac_value(row) for row in self.main], dtype=int)

    def ac_distribution(self) -> pd.DataFrame:
        values = self.ac_values()
        return _count_table(values, range(0, 11), lambda k: str(k))


# ---------------------------------------------------------------------------
# 제약 조건 및 필터
# ---------------------------------------------------------------------------
def validate_constraints(fixed: Sequence[int], excluded: Sequence[int]) -> list[str]:
    errors: list[str] = []
    fixed_list, excluded_list = list(fixed), list(excluded)
    for name, values in (("고정수", fixed_list), ("제외수", excluded_list)):
        if any(not (NUM_MIN <= v <= NUM_MAX) for v in values):
            errors.append(f"{name}는 {NUM_MIN}~{NUM_MAX} 범위여야 합니다.")
        if len(set(values)) != len(values):
            errors.append(f"{name}에 중복된 번호가 있습니다.")
    if len(fixed_list) > MAX_FIXED:
        errors.append(f"고정수는 최대 {MAX_FIXED}개까지 지정할 수 있습니다.")
    if len(excluded_list) > MAX_EXCLUDED:
        errors.append(f"제외수는 {MAX_EXCLUDED + 1}개 미만(최대 {MAX_EXCLUDED}개)이어야 합니다.")
    overlap = sorted(set(fixed_list) & set(excluded_list))
    if overlap:
        errors.append(f"고정수와 제외수가 겹칩니다: {overlap}")
    if NUM_MAX - len(set(excluded_list)) < PICK_COUNT:
        errors.append("제외수가 너무 많아 6개 번호를 구성할 수 없습니다.")
    return errors


@dataclass(frozen=True)
class FilterConfig:
    """조합 필터. None이면 해당 조건을 적용하지 않는다."""

    sum_range: Optional[tuple[int, int]] = None
    odd_range: Optional[tuple[int, int]] = (1, 5)
    low_range: Optional[tuple[int, int]] = (1, 5)
    min_ac: Optional[int] = DEFAULT_AC_MIN
    max_consecutive_pairs: Optional[int] = DEFAULT_CONSEC_MAX

    @classmethod
    def from_history(cls, stats: LottoStatistics) -> "FilterConfig":
        s = stats.sum_stats()
        return cls(sum_range=(math.floor(s.lower), math.ceil(s.upper)))

    def violations(self, numbers: Sequence[int]) -> tuple[str, ...]:
        nums = sorted(int(x) for x in numbers)
        found: list[str] = []
        total = sum(nums)
        if self.sum_range is not None and not (self.sum_range[0] <= total <= self.sum_range[1]):
            found.append(f"합계 {total} (허용 {self.sum_range[0]}~{self.sum_range[1]})")
        odd = odd_count(nums)
        if self.odd_range is not None and not (self.odd_range[0] <= odd <= self.odd_range[1]):
            found.append(f"홀수 {odd}개 (허용 {self.odd_range[0]}~{self.odd_range[1]})")
        low = low_count(nums)
        if self.low_range is not None and not (self.low_range[0] <= low <= self.low_range[1]):
            found.append(f"저번호 {low}개 (허용 {self.low_range[0]}~{self.low_range[1]})")
        if self.min_ac is not None:
            ac = ac_value(nums)
            if ac < self.min_ac:
                found.append(f"AC {ac} (최소 {self.min_ac})")
        if self.max_consecutive_pairs is not None:
            pairs = consecutive_pairs(nums)
            if pairs > self.max_consecutive_pairs:
                found.append(f"연번 {pairs}쌍 (최대 {self.max_consecutive_pairs})")
        return tuple(found)

    def relaxation_levels(self) -> list["FilterConfig"]:
        """엄격 → 완화 순서의 필터 목록. 마지막 단계는 필터 없음(유효성만 검사)."""
        no_ac_consec = replace(self, min_ac=None, max_consecutive_pairs=None)
        no_sum = replace(no_ac_consec, sum_range=None)
        none = FilterConfig(None, None, None, None, None)
        levels: list[FilterConfig] = []
        for cfg in (self, no_ac_consec, no_sum, none):
            if not levels or cfg != levels[-1]:
                levels.append(cfg)
        return levels


# ---------------------------------------------------------------------------
# 추천 엔진
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class ModeParams:
    freq_weight: float = 0.5  # 모드 A: 빈도 가중 비율(0~1), 나머지는 미출현 가중
    cold_scheme: str = "sqrt"  # 모드 B: "sqrt"(제곱근) | "exp"(지수)
    cold_tau: float = 5.0  # 모드 B 지수 스케일 τ (exp 방식에서 w = exp(gap/τ))
    smoothing: float = 1.0  # 모드 C: 라플라스 스무딩 값(>0)
    similarity_boost: float = 0.0  # 모드 C: 직전 회차와 유사한 과거 전이에 주는 가중(0이면 끔)


@dataclass(frozen=True)
class GameResult:
    numbers: tuple[int, ...]
    mode: str
    relax_level: int  # 0이면 모든 필터 통과
    attempts: int
    violations: tuple[str, ...]

    @property
    def ok(self) -> bool:
        return not self.violations


class RecommendationEngine:
    """
    모든 추천 결과는 중복 없는 1~45 정수 6개를 오름차순으로 반환한다.
    샘플링은 Gumbel-top-k 트릭으로 구현한 비복원 가중 추출이다.
    """

    def __init__(self, draws: pd.DataFrame, include_bonus: bool = False, seed: Optional[int] = None):
        self.stats = LottoStatistics(draws)
        self.include_bonus = include_bonus
        self.rng = np.random.default_rng(seed)

    # -- 가중치 (로그 공간) ------------------------------------------------
    def log_weights(self, mode: str, params: ModeParams) -> np.ndarray:
        if mode == "A":
            return self._log_weights_a(params.freq_weight)
        if mode == "B":
            return self._log_weights_b(params.cold_scheme, params.cold_tau)
        if mode == "C":
            return self._log_weights_c(params.smoothing, params.similarity_boost)
        raise LottoError(f"알 수 없는 추천 모드: {mode}")

    def _log_weights_a(self, alpha: float) -> np.ndarray:
        if not 0.0 <= alpha <= 1.0:
            raise LottoError("모드 A의 빈도 가중 비율은 0~1 사이여야 합니다.")
        freq = self.stats.frequency(self.include_bonus).to_numpy(dtype=float) + 1.0
        gap = self.stats.gap_since_last(self.include_bonus).to_numpy(dtype=float) + 1.0
        weights = alpha * freq / freq.sum() + (1.0 - alpha) * gap / gap.sum()
        return np.log(weights)

    def _log_weights_b(self, scheme: str, tau: float) -> np.ndarray:
        gap = self.stats.gap_since_last(self.include_bonus).to_numpy(dtype=float)
        if scheme == "sqrt":
            return 0.5 * np.log(gap + 1.0)  # w = sqrt(gap + 1)
        if scheme == "exp":
            if tau <= 0:
                raise LottoError("모드 B 지수 스케일 τ는 0보다 커야 합니다.")
            return gap / tau  # w = exp(gap / τ)
        raise LottoError(f"알 수 없는 모드 B 방식: {scheme}")

    def _log_weights_c(self, smoothing: float, similarity_boost: float) -> np.ndarray:
        if smoothing <= 0:
            raise LottoError("모드 C의 스무딩 값은 0보다 커야 합니다.")
        mat = self.stats.indicator(False).astype(float)
        if self.stats.n < 2:
            return np.zeros(NUM_MAX)
        prev, nxt, last = mat[:-1], mat[1:], mat[-1]
        inter = prev @ last
        jaccard = inter / (2 * PICK_COUNT - inter)  # 두 집합 모두 크기 6
        transition_w = 1.0 + similarity_boost * jaccard
        counts = (prev * transition_w[:, None]).T @ nxt  # counts[i, j]: i 출현 다음 회차 j 출현
        probs = (counts + smoothing) / (counts.sum(axis=1, keepdims=True) + smoothing * NUM_MAX)
        last_idx = np.flatnonzero(last)
        next_probs = probs[last_idx].mean(axis=0)
        return np.log(next_probs)

    # -- 샘플링 -------------------------------------------------------------
    def _sample(self, log_w: np.ndarray, fixed_idx: np.ndarray, allowed: np.ndarray) -> tuple[int, ...]:
        k = PICK_COUNT - len(fixed_idx)
        keys = log_w[allowed] + self.rng.gumbel(size=allowed.size)
        chosen = allowed[np.argsort(-keys)[:k]]
        picked = np.concatenate([fixed_idx, chosen]) + 1
        return tuple(sorted(int(x) for x in picked))

    def _generate_one(
        self,
        mode: str,
        log_w: np.ndarray,
        fixed_idx: np.ndarray,
        allowed: np.ndarray,
        filters: FilterConfig,
        max_iter: int,
        seen: set[tuple[int, ...]],
    ) -> GameResult:
        """단계별 필터로 최대 max_iter회 시도한다. 전부 실패해도 최선의 근사 조합을 반환하므로 무한 루프가 없다."""
        best: Optional[tuple[tuple[int, ...], int, tuple[str, ...]]] = None
        attempts = 0
        for level, cfg in enumerate(filters.relaxation_levels()):
            for _ in range(max_iter):
                attempts += 1
                numbers = self._sample(log_w, fixed_idx, allowed)
                violations = cfg.violations(numbers)
                if numbers in seen:
                    violations = (*violations, "이전 게임과 중복")
                if not violations:
                    return GameResult(numbers, mode, level, attempts, ())
                if best is None or len(violations) < len(best[2]):
                    best = (numbers, level, violations)
        assert best is not None  # max_iter >= 1 이므로 항상 채워짐
        numbers, level, violations = best
        return GameResult(numbers, mode, level, attempts, violations)

    def generate(
        self,
        mode: str,
        n_games: int,
        params: ModeParams = ModeParams(),
        fixed: Sequence[int] = (),
        excluded: Sequence[int] = (),
        filters: Optional[FilterConfig] = None,
        max_iter: int = DEFAULT_MAX_ITER,
    ) -> list[GameResult]:
        if n_games < 1:
            raise LottoError("생성 게임 수는 1 이상이어야 합니다.")
        if max_iter < 1:
            raise LottoError("max_iter는 1 이상이어야 합니다.")
        errors = validate_constraints(fixed, excluded)
        if errors:
            raise ConstraintError(" / ".join(errors))

        filters = filters or FilterConfig.from_history(self.stats)
        log_w = self.log_weights(mode, params)
        fixed_set, excluded_set = set(fixed), set(excluded)
        fixed_idx = np.array(sorted(f - 1 for f in fixed_set), dtype=int)
        allowed = np.array(
            [x for x in range(NUM_MAX) if (x + 1) not in excluded_set and (x + 1) not in fixed_set],
            dtype=int,
        )
        seen: set[tuple[int, ...]] = set()
        results: list[GameResult] = []
        for _ in range(n_games):
            result = self._generate_one(mode, log_w, fixed_idx, allowed, filters, max_iter, seen)
            seen.add(result.numbers)
            results.append(result)
        return results


# ---------------------------------------------------------------------------
# 내보내기 / 데모 데이터
# ---------------------------------------------------------------------------
def results_to_dataframe(results: Sequence[GameResult]) -> pd.DataFrame:
    rows = []
    for i, result in enumerate(results, start=1):
        metrics = game_metrics(result.numbers)
        row = {"게임": i, "모드": result.mode}
        for j, num in enumerate(result.numbers, start=1):
            row[f"번호{j}"] = num
        row.update(metrics)
        row["완화단계"] = result.relax_level
        row["경고"] = ", ".join(result.violations)
        rows.append(row)
    return pd.DataFrame(rows)


def results_to_excel_bytes(df: pd.DataFrame) -> bytes:
    buffer = io.BytesIO()
    with pd.ExcelWriter(buffer, engine="openpyxl") as writer:
        df.to_excel(writer, index=False, sheet_name="추천번호")
    return buffer.getvalue()


def results_to_text(results: Sequence[GameResult]) -> str:
    lines = ["로또 6/45 추천 번호 (통계 참고용, 당첨을 보장하지 않습니다)", ""]
    for i, result in enumerate(results, start=1):
        m = game_metrics(result.numbers)
        numbers = ", ".join(f"{n:02d}" for n in result.numbers)
        lines.append(
            f"게임 {i} [{result.mode}]: {numbers} | 합계 {m['합계']} | 홀{m['홀수']}:짝{m['짝수']} "
            f"| 저{m['저번호']}:고{m['고번호']} | AC {m['AC']} | 연번 {m['연번쌍']}쌍"
        )
    return "\n".join(lines) + "\n"


def generate_demo_tsv(n_draws: int = 300, seed: Optional[int] = None) -> bytes:
    """검증용 가상 데이터(실제 당첨 번호 아님). 실제 파일과 동일한 탭 구분 스키마를 따른다."""
    rng = np.random.default_rng(seed)
    base = pd.Timestamp("2026-12-05")
    rows = []
    for i in range(n_draws):  # i=0 이 최신 회차 (파일은 실제 데이터처럼 내림차순)
        perm = rng.permutation(NUM_MAX) + 1
        main = np.sort(perm[:PICK_COUNT])
        row = {
            ROUND_COL: 1253 - i,
            DATE_COL: (base - pd.Timedelta(weeks=i)).strftime("%Y-%m-%d"),
        }
        for j, num in enumerate(main, start=1):
            row[f"n{j}"] = int(num)
        row[BONUS_COL] = int(perm[PICK_COUNT])
        row["totSellamnt"] = int(rng.integers(100_000_000_000, 130_000_000_000))
        rows.append(row)
    return pd.DataFrame(rows).to_csv(sep="\t", index=False).encode("utf-8")
