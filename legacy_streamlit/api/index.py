"""
로또 6/45 웹 API (Vercel FastAPI 엔트리포인트).

- 모든 계산은 lotto_engine.py 가 담당하고, 이 파일은 HTTP 입출력만 다룬다.
- Vercel 에서는 api/index.py 의 `app` 이 /api/* 요청을 처리하고, public/ 의 화면은 정적 파일로 제공된다.
- 로컬 미리보기: `python -m uvicorn api.index:app --port 8000` 실행 후 http://localhost:8000 접속.
"""

from __future__ import annotations

import base64
import binascii
import json
import math
import sys
from dataclasses import asdict
from functools import lru_cache
from pathlib import Path
from typing import Literal, Optional

import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from lotto_engine import (  # noqa: E402
    DEFAULT_MAX_ITER,
    NUM_MAX,
    NUM_MIN,
    PICK_COUNT,
    ROUND_COL,
    ColumnMappingError,
    FilterConfig,
    GameResult,
    LottoDataLoader,
    LottoError,
    LottoStatistics,
    ModeParams,
    RecommendationEngine,
    ball_color,
    game_metrics,
    generate_demo_tsv,
    results_to_dataframe,
    results_to_excel_bytes,
    results_to_text,
)

DEFAULT_FILE = ROOT / "cashlogy-lotto-all.csv"
PUBLIC_DIR = ROOT / "public"
DEMO_FILENAME = "데모_가상데이터.tsv"
DEMO_SEED = 20261210
# Vercel 요청 본문 한도는 약 4.5MB 이고 base64 는 원본보다 약 33% 커지므로 원본은 3MB 로 제한한다.
MAX_UPLOAD_BYTES = 3 * 1024 * 1024
MAX_EXPORT_GAMES = 50

app = FastAPI(title="로또 6/45 분석기 API", version="2.0.0")


# ---------------------------------------------------------------------------
# 요청 모델
# ---------------------------------------------------------------------------
class SourceSpec(BaseModel):
    kind: Literal["default", "demo", "upload"] = "default"
    filename: Optional[str] = None
    data_b64: Optional[str] = None  # kind == "upload" 일 때 파일 바이트(base64)
    mapping: dict[str, str] = Field(default_factory=dict)  # 표준 컬럼명 -> 원본 컬럼명
    demo_seed: int = DEMO_SEED


class LoadRequest(BaseModel):
    source: SourceSpec = Field(default_factory=SourceSpec)


class StatsRequest(BaseModel):
    source: SourceSpec = Field(default_factory=SourceSpec)
    round_from: Optional[int] = None
    round_to: Optional[int] = None
    include_bonus: bool = False
    recent_n: int = Field(15, ge=1, le=200)
    top_n: int = Field(10, ge=1, le=45)


class ModeParamsIn(BaseModel):
    freq_weight: float = Field(0.5, ge=0, le=1)
    cold_scheme: Literal["sqrt", "exp"] = "sqrt"
    cold_tau: float = Field(5.0, gt=0, le=100)
    smoothing: float = Field(1.0, gt=0, le=10)
    similarity_boost: float = Field(0.0, ge=0, le=5)


class FilterIn(BaseModel):
    sum_min: Optional[int] = None  # 둘 다 None 이면 합계 필터 없음
    sum_max: Optional[int] = None
    odd_min: int = Field(1, ge=0, le=6)
    odd_max: int = Field(5, ge=0, le=6)
    low_min: int = Field(1, ge=0, le=6)
    low_max: int = Field(5, ge=0, le=6)
    min_ac: int = Field(7, ge=0, le=10)  # 0 이면 제한 없음
    max_consecutive: int = Field(2, ge=0, le=5)  # 5 이면 제한 없음


class RecommendRequest(BaseModel):
    source: SourceSpec = Field(default_factory=SourceSpec)
    mode: Literal["A", "B", "C"] = "A"
    n_games: int = Field(5, ge=1, le=10)
    include_bonus: bool = False
    params: ModeParamsIn = Field(default_factory=ModeParamsIn)
    fixed: list[int] = Field(default_factory=list)
    excluded: list[int] = Field(default_factory=list)
    filters: FilterIn = Field(default_factory=FilterIn)
    max_iter: int = Field(DEFAULT_MAX_ITER, ge=1, le=100_000)
    seed: Optional[int] = None


class ExportGame(BaseModel):
    numbers: list[int] = Field(min_length=PICK_COUNT, max_length=PICK_COUNT)
    mode: str = Field(max_length=4)
    relax_level: int = Field(0, ge=0, le=10)
    violations: list[str] = Field(default_factory=list)


class ExportRequest(BaseModel):
    format: Literal["xlsx", "txt"] = "xlsx"
    games: list[ExportGame] = Field(min_length=1, max_length=MAX_EXPORT_GAMES)


# ---------------------------------------------------------------------------
# 공통 헬퍼
# ---------------------------------------------------------------------------
def _source_bytes(spec: SourceSpec) -> tuple[bytes, str]:
    if spec.kind == "default":
        if not DEFAULT_FILE.exists():
            raise HTTPException(status_code=500, detail=f"기본 데이터 파일이 없습니다: {DEFAULT_FILE.name}")
        return DEFAULT_FILE.read_bytes(), DEFAULT_FILE.name
    if spec.kind == "demo":
        return generate_demo_tsv(seed=spec.demo_seed), DEMO_FILENAME
    if not spec.filename or not spec.data_b64:
        raise HTTPException(status_code=400, detail="업로드된 파일이 없습니다.")
    try:
        data = base64.b64decode(spec.data_b64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail="파일 데이터를 해석할 수 없습니다.") from exc
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="파일이 너무 큽니다 (최대 3MB).")
    return data, spec.filename


@lru_cache(maxsize=8)
def _load_cached(data: bytes, filename: str, mapping: tuple[tuple[str, str], ...]):
    return LottoDataLoader.load(data, filename, dict(mapping))


def _load(spec: SourceSpec):
    """(정제된 회차 DataFrame, CleaningReport, 파일명)을 반환한다. 같은 입력은 캐시에서 바로 돌려준다."""
    data, name = _source_bytes(spec)
    mapping = tuple(sorted(spec.mapping.items()))
    try:
        draws, report = _load_cached(data, name, mapping)
    except ColumnMappingError as exc:
        raise HTTPException(
            status_code=422,
            detail={
                "error": "column_mapping",
                "message": str(exc),
                "missing": exc.missing,
                "columns": exc.columns,
            },
        ) from exc
    except LottoError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return draws, report, name


def _records(df: pd.DataFrame) -> list[dict]:
    """DataFrame 을 JSON 호환 레코드 목록으로 바꾼다 (numpy 타입, NaN, 날짜를 안전하게 처리)."""
    return json.loads(df.to_json(orient="records", force_ascii=False, date_format="iso"))


def _window(draws: pd.DataFrame, round_from: Optional[int], round_to: Optional[int]):
    lo, hi = int(draws[ROUND_COL].min()), int(draws[ROUND_COL].max())
    start = lo if round_from is None else round_from
    end = hi if round_to is None else round_to
    if start > end:
        raise HTTPException(status_code=422, detail="시작 회차가 끝 회차보다 클 수 없습니다.")
    window = draws[(draws[ROUND_COL] >= start) & (draws[ROUND_COL] <= end)]
    if window.empty:
        raise HTTPException(status_code=422, detail="선택한 회차 범위에 데이터가 없습니다.")
    return window, (lo, hi)


def _build_filters(f: FilterIn) -> FilterConfig:
    if (f.sum_min is None) != (f.sum_max is None):
        raise HTTPException(status_code=422, detail="합계 범위는 최소·최대를 모두 입력하거나 모두 비워 두세요.")
    if f.sum_min is not None and f.sum_min > f.sum_max:
        raise HTTPException(status_code=422, detail="합계 최소값이 최대값보다 큽니다.")
    if f.odd_min > f.odd_max:
        raise HTTPException(status_code=422, detail="홀수 개수 허용 범위가 올바르지 않습니다.")
    if f.low_min > f.low_max:
        raise HTTPException(status_code=422, detail="저번호 개수 허용 범위가 올바르지 않습니다.")
    return FilterConfig(
        sum_range=(f.sum_min, f.sum_max) if f.sum_min is not None else None,
        odd_range=(f.odd_min, f.odd_max),
        low_range=(f.low_min, f.low_max),
        min_ac=f.min_ac or None,
        max_consecutive_pairs=f.max_consecutive if f.max_consecutive < 5 else None,
    )


def _game_payload(index: int, result: GameResult) -> dict:
    return {
        "index": index,
        "numbers": list(result.numbers),
        "mode": result.mode,
        "relax_level": result.relax_level,
        "attempts": result.attempts,
        "violations": list(result.violations),
        "metrics": game_metrics(result.numbers),
        "colors": [ball_color(n) for n in result.numbers],
    }


# ---------------------------------------------------------------------------
# 엔드포인트
# ---------------------------------------------------------------------------
@app.post("/api/load")
def load_data(req: LoadRequest):
    """데이터를 읽고 검증한 결과(정제 리포트, 미리보기, 기본 필터 값)를 돌려준다."""
    draws, report, name = _load(req.source)
    lo, hi = int(draws[ROUND_COL].min()), int(draws[ROUND_COL].max())
    sums = LottoStatistics(draws).sum_stats()
    return {
        "source_name": name,
        "report": asdict(report),
        "round_min": lo,
        "round_max": hi,
        "valid_rows": int(len(draws)),
        "default_filters": {"sum_min": math.floor(sums.lower), "sum_max": math.ceil(sums.upper)},
        "preview": _records(draws.tail(20).iloc[::-1]),
    }


@app.post("/api/stats")
def stats(req: StatsRequest):
    """선택한 회차 구간의 통계 지표 전체를 계산한다."""
    draws, _, _ = _load(req.source)
    window, (lo, hi) = _window(draws, req.round_from, req.round_to)
    st_ = LottoStatistics(window)
    sums = st_.sum_stats()
    ac = st_.ac_values()

    freq = st_.frequency_table(req.include_bonus)
    top = freq.sort_values(["출현횟수", "번호"], ascending=[False, True]).head(req.top_n)
    bottom = freq.sort_values(["출현횟수", "번호"], ascending=[True, True]).head(req.top_n)

    gap = st_.gap_since_last(req.include_bonus)
    absent = {int(n) for n in st_.absent_in_recent(req.recent_n, req.include_bonus)}
    longest = gap.sort_values(ascending=False, kind="stable").head(10)

    latest = int(window[ROUND_COL].max())
    return {
        "round_bounds": {"min": lo, "max": hi},
        "summary": {
            "draws": st_.n,
            "latest_round": latest,
            "sum_mean": round(sums.mean, 2),
            "sum_std": round(sums.std, 2),
            "ac_mean": round(float(ac.mean()), 2),
        },
        "frequency": _records(freq),
        "top": _records(top),
        "bottom": _records(bottom),
        "gap": [
            {"number": int(n), "gap": int(g), "absent_recent": int(n) in absent} for n, g in gap.items()
        ],
        "absent_recent": sorted(absent),
        "recent_n": req.recent_n,
        "longest": [{"number": int(n), "gap": int(g)} for n, g in longest.items()],
        "odd_even": _records(st_.odd_even_distribution()),
        "low_high": _records(st_.low_high_distribution()),
        "sum": {
            "values": [int(x) for x in sums.series],
            "mean": round(sums.mean, 2),
            "std": round(sums.std, 2),
            "lower": sums.lower,
            "upper": sums.upper,
            "p10": sums.p10,
            "p90": sums.p90,
            "within_ratio": round(sums.within_ratio, 1),
        },
        "consecutive": _records(st_.consecutive_distribution()),
        "last_digit": _records(st_.last_digit_distribution()),
        "same_last_digit_ratio": round(st_.same_last_digit_ratio(), 1),
        "ac": _records(st_.ac_distribution()),
    }


@app.post("/api/recommend")
def recommend(req: RecommendRequest):
    """모드 A·B·C 중 하나로 조건을 만족하는 번호 세트를 생성한다."""
    draws, _, _ = _load(req.source)
    filters = _build_filters(req.filters)
    params = ModeParams(
        freq_weight=req.params.freq_weight,
        cold_scheme=req.params.cold_scheme,
        cold_tau=req.params.cold_tau,
        smoothing=req.params.smoothing,
        similarity_boost=req.params.similarity_boost,
    )
    try:
        engine = RecommendationEngine(draws, include_bonus=req.include_bonus, seed=req.seed)
        results = engine.generate(
            mode=req.mode,
            n_games=req.n_games,
            params=params,
            fixed=req.fixed,
            excluded=req.excluded,
            filters=filters,
            max_iter=req.max_iter,
        )
    except LottoError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return {
        "mode": req.mode,
        "fixed": sorted(req.fixed),
        "excluded": sorted(req.excluded),
        "relaxed_count": sum(1 for r in results if r.relax_level > 0),
        "games": [_game_payload(i, r) for i, r in enumerate(results, start=1)],
    }


@app.post("/api/export")
def export(req: ExportRequest):
    """화면에 표시된 게임 목록을 xlsx 또는 txt 파일로 내려준다."""
    results: list[GameResult] = []
    for game in req.games:
        nums = sorted(game.numbers)
        if len(set(nums)) != PICK_COUNT or any(not (NUM_MIN <= n <= NUM_MAX) for n in nums):
            raise HTTPException(status_code=422, detail="번호는 1~45 사이의 중복 없는 6개여야 합니다.")
        results.append(
            GameResult(
                numbers=tuple(nums),
                mode=game.mode,
                relax_level=game.relax_level,
                attempts=0,
                violations=tuple(game.violations),
            )
        )

    if req.format == "txt":
        return Response(
            content=results_to_text(results).encode("utf-8"),
            media_type="text/plain; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="lotto_recommendations.txt"'},
        )
    return Response(
        content=results_to_excel_bytes(results_to_dataframe(results)),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="lotto_recommendations.xlsx"'},
    )


# 로컬 미리보기용: 라우트 등록 뒤에 마운트해야 /api/* 가 먼저 매칭된다.
# Vercel 에서는 public/ 을 CDN 이 직접 제공하므로 이 마운트는 사용되지 않는다.
if PUBLIC_DIR.is_dir():
    app.mount("/", StaticFiles(directory=str(PUBLIC_DIR), html=True), name="public")
