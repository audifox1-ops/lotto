"""웹 API(api/index.py) 엔드포인트 테스트. 실행: python -m pytest tests/test_api.py -v"""

from __future__ import annotations

import base64
import io
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from api.index import app  # noqa: E402

client = TestClient(app)
DEMO = {"kind": "demo", "demo_seed": 7}


def _post(path: str, body: dict):
    return client.post(path, json=body)


def test_load_default_file_reports_valid_rows_and_filters():
    res = _post("/api/load", {"source": {"kind": "default"}})
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["report"]["valid_rows"] > 0
    assert data["round_min"] <= data["round_max"]
    assert data["default_filters"]["sum_min"] <= data["default_filters"]["sum_max"]
    assert len(data["preview"]) <= 20


def test_load_demo_source_works_without_file():
    res = _post("/api/load", {"source": DEMO})
    assert res.status_code == 200, res.text
    assert res.json()["report"]["valid_rows"] == 300


def test_stats_returns_full_frequency_table_and_patterns():
    res = _post("/api/stats", {"source": DEMO, "top_n": 5})
    assert res.status_code == 200, res.text
    data = res.json()
    assert len(data["frequency"]) == 45
    assert len(data["top"]) == 5 and len(data["bottom"]) == 5
    assert len(data["gap"]) == 45
    assert len(data["sum"]["values"]) == 300
    assert data["sum"]["lower"] <= data["sum"]["mean"] <= data["sum"]["upper"]


def test_stats_bonus_toggle_changes_total_counts():
    plain = _post("/api/stats", {"source": DEMO, "include_bonus": False}).json()
    bonus = _post("/api/stats", {"source": DEMO, "include_bonus": True}).json()
    total_plain = sum(r["출현횟수"] for r in plain["frequency"])
    total_bonus = sum(r["출현횟수"] for r in bonus["frequency"])
    assert total_plain == 300 * 6
    assert total_bonus == 300 * 7


def test_stats_rejects_reversed_round_range():
    res = _post("/api/stats", {"source": DEMO, "round_from": 100, "round_to": 50})
    assert res.status_code == 422


@pytest.mark.parametrize("mode", ["A", "B", "C"])
def test_recommend_returns_valid_games_for_each_mode(mode):
    res = _post(
        "/api/recommend",
        {"source": DEMO, "mode": mode, "n_games": 5, "seed": 1, "fixed": [7], "excluded": [1, 2, 3]},
    )
    assert res.status_code == 200, res.text
    games = res.json()["games"]
    assert len(games) == 5
    seen = set()
    for g in games:
        nums = g["numbers"]
        assert len(nums) == 6 and len(set(nums)) == 6
        assert nums == sorted(nums)
        assert all(1 <= n <= 45 for n in nums)
        assert 7 in nums
        assert not set(nums) & {1, 2, 3}
        assert tuple(nums) not in seen
        seen.add(tuple(nums))
        assert len(g["colors"]) == 6


def test_recommend_rejects_overlapping_fixed_and_excluded():
    res = _post("/api/recommend", {"source": DEMO, "fixed": [7], "excluded": [7]})
    assert res.status_code == 422
    assert "겹칩니다" in res.json()["detail"]


def test_recommend_rejects_too_many_fixed_numbers():
    res = _post("/api/recommend", {"source": DEMO, "fixed": [1, 2, 3, 4, 5, 6]})
    assert res.status_code == 422


def test_recommend_rejects_inverted_filter_range():
    res = _post(
        "/api/recommend",
        {"source": DEMO, "filters": {"sum_min": 200, "sum_max": 100}},
    )
    assert res.status_code == 422


def test_recommend_impossible_filters_terminate_with_relaxation():
    res = _post(
        "/api/recommend",
        {
            "source": DEMO,
            "n_games": 2,
            "max_iter": 50,
            "seed": 3,
            "filters": {"sum_min": 300, "sum_max": 301},
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["relaxed_count"] >= 1


def test_export_xlsx_and_txt_produce_files():
    games = [
        {"numbers": [1, 2, 3, 4, 5, 6], "mode": "A", "relax_level": 0, "violations": []},
        {"numbers": [7, 12, 19, 25, 33, 44], "mode": "C", "relax_level": 1, "violations": ["AC 4 (최소 7)"]},
    ]
    xlsx = _post("/api/export", {"format": "xlsx", "games": games})
    assert xlsx.status_code == 200
    assert xlsx.content[:2] == b"PK"  # xlsx 는 zip 컨테이너
    assert "lotto_recommendations.xlsx" in xlsx.headers["content-disposition"]

    txt = _post("/api/export", {"format": "txt", "games": games})
    assert txt.status_code == 200
    assert "게임 2 [C]" in txt.text


def test_export_rejects_invalid_numbers():
    games = [{"numbers": [1, 1, 3, 4, 5, 6], "mode": "A", "relax_level": 0, "violations": []}]
    res = _post("/api/export", {"format": "txt", "games": games})
    assert res.status_code == 422


def test_upload_with_bad_base64_is_rejected():
    res = _post(
        "/api/load",
        {"source": {"kind": "upload", "filename": "x.csv", "data_b64": "!!!not-base64!!!"}},
    )
    assert res.status_code == 400


def test_upload_missing_columns_returns_mapping_detail():
    csv_text = "foo,bar,baz\n1,2,3\n"
    encoded = base64.b64encode(csv_text.encode("utf-8")).decode("ascii")
    res = _post("/api/load", {"source": {"kind": "upload", "filename": "x.csv", "data_b64": encoded}})
    assert res.status_code == 422
    detail = res.json()["detail"]
    assert detail["error"] == "column_mapping"
    assert "회차" in detail["missing"]
    assert set(detail["columns"]) == {"foo", "bar", "baz"}


def test_upload_with_manual_mapping_loads():
    header = "round\tA\tB\tC\tD\tE\tF\tbonusX\n"
    rows = "".join(f"{i}\t{i%5+1}\t{i%5+7}\t{i%5+13}\t{i%5+19}\t{i%5+25}\t{i%5+31}\t{i%5+40}\n" for i in range(1, 30))
    encoded = base64.b64encode((header + rows).encode("utf-8")).decode("ascii")
    mapping = {"회차": "round", "n1": "A", "n2": "B", "n3": "C", "n4": "D", "n5": "E", "n6": "F", "bonus": "bonusX"}
    res = _post(
        "/api/load",
        {"source": {"kind": "upload", "filename": "x.tsv", "data_b64": encoded, "mapping": mapping}},
    )
    assert res.status_code == 200, res.text
    assert res.json()["report"]["valid_rows"] == 29


def test_root_serves_frontend_when_public_dir_exists():
    res = client.get("/")
    assert res.status_code == 200
    assert "로또 6/45" in res.text
