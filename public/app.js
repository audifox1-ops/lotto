/* 로또 6/45 화면 로직 (순수 정적 파일, 계산은 모두 /api/* 서버에서 수행) */
(() => {
  "use strict";

  const PICK = 6;
  const MAX_FIXED = 5;
  const MAX_EXCLUDED = 38;
  const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
  const NUMS = Array.from({ length: 45 }, (_, i) => i + 1);

  // ------------------------------------------------------------------
  // 공통 유틸
  // ------------------------------------------------------------------
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (n) => Number(n).toLocaleString("ko-KR");
  const randomSeed = () => Math.floor(Math.random() * 1e9);

  function ballColor(n) {
    if (n <= 10) return "#fbc400";
    if (n <= 20) return "#69c8f2";
    if (n <= 30) return "#ff7272";
    if (n <= 40) return "#aaaaaa";
    return "#b0d840";
  }

  function intOrNull(input) {
    const raw = String(input.value).trim();
    if (raw === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }

  // 요소 생성 헬퍼: 문자열 children 은 텍스트 노드로 들어가므로 사용자 데이터도 안전하다.
  function h(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === "class") node.className = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else if (value === true) node.setAttribute(key, "");
      else if (value !== false && value !== null && value !== undefined) node.setAttribute(key, value);
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function cell(value) {
    if (value === null || value === undefined || value === "") return "-";
    if (typeof value === "number" && !Number.isInteger(value)) return value.toFixed(2);
    return String(value);
  }

  function renderTable(el, rows, columns) {
    el.replaceChildren(
      h("thead", {}, h("tr", {}, ...columns.map((c) => h("th", {}, c.label || c.key)))),
      h(
        "tbody",
        {},
        ...rows.map((row) => h("tr", {}, ...columns.map((c) => h("td", {}, cell(row[c.key]))))),
      ),
    );
  }

  class ApiError extends Error {
    constructor(message, detail, status) {
      super(message);
      this.detail = detail;
      this.status = status;
    }
  }

  async function api(path, body) {
    let res;
    try {
      res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      throw new ApiError("서버에 연결할 수 없습니다. 네트워크 상태를 확인하세요.");
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const detail = data ? data.detail : undefined;
      let message = `요청 실패 (HTTP ${res.status})`;
      if (typeof detail === "string") message = detail;
      else if (detail && typeof detail.message === "string") message = detail.message;
      else if (Array.isArray(detail)) message = detail.map((d) => d.msg).join(" / ");
      throw new ApiError(message, detail, res.status);
    }
    return data;
  }

  // ------------------------------------------------------------------
  // 상태
  // ------------------------------------------------------------------
  const state = {
    source: { kind: "default" },
    uploadSpec: null, // 마지막으로 고른 업로드 파일 (소스를 바꿨다 돌아올 때 재사용)
    ready: false, // 데이터 로드 성공 여부
    defaults: null,
    fixed: new Set(),
    excluded: new Set(),
    result: null, // 마지막 /api/recommend 응답
    statsSeq: 0,
    timer: null,
  };

  function setStatus(text, kind) {
    const el = $("data-status");
    el.textContent = text;
    el.className = `status ${kind || ""}`.trim();
  }

  // ------------------------------------------------------------------
  // 데이터 패널
  // ------------------------------------------------------------------
  async function loadData() {
    state.ready = false;
    hideMapping();
    if (!state.source) {
      setStatus("업로드할 파일을 선택하세요.", "info");
      updateValidation();
      return;
    }
    setStatus("데이터를 읽는 중…", "info");
    try {
      const info = await api("/api/load", { source: state.source });
      state.ready = true;
      state.defaults = info.default_filters;
      setStatus(`로드 완료: ${fmt(info.valid_rows)}회차 (원본 ${fmt(info.report.source_rows)}행)`, "ok");
      renderReport(info);
      setRoundBounds(info.round_min, info.round_max);
      applyDefaultFilters(info.default_filters);
      refreshDashboard();
    } catch (err) {
      const detail = err.detail;
      if (detail && typeof detail === "object" && detail.error === "column_mapping") {
        showMapping(detail);
        setStatus("자동 컬럼 매핑에 실패했습니다. 아래에서 직접 지정하세요.", "warn");
      } else {
        setStatus(err.message, "error");
        clearReport();
      }
    }
    updateValidation();
  }

  function onSourceChange(event) {
    const kind = event.target.value;
    $("upload-box").hidden = kind !== "upload";
    $("demo-box").hidden = kind !== "demo";
    if (kind === "default") {
      state.source = { kind: "default" };
    } else if (kind === "demo") {
      state.source = { kind: "demo", demo_seed: randomSeed() };
    } else {
      state.source = state.uploadSpec;
    }
    loadData();
  }

  function onFileChosen(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      state.uploadSpec = null;
      state.source = null;
      setStatus("파일이 너무 큽니다 (최대 3MB).", "error");
      updateValidation();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = String(reader.result).split(",")[1] || "";
      state.uploadSpec = { kind: "upload", filename: file.name, data_b64: base64, mapping: {} };
      state.source = state.uploadSpec;
      loadData();
    };
    reader.onerror = () => setStatus("파일을 읽을 수 없습니다.", "error");
    reader.readAsDataURL(file);
  }

  function renderReport(info) {
    const r = info.report;
    const dropped = Object.entries(r.dropped || {});
    $("report-box").hidden = false;
    $("report-body").replaceChildren(
      h(
        "p",
        { class: "hint" },
        `인코딩: ${r.encoding} · 구분자: ${r.separator} · 원본 ${fmt(r.source_rows)}행 → 유효 ${fmt(r.valid_rows)}회차`,
      ),
      dropped.length
        ? h("ul", {}, ...dropped.map(([reason, count]) => h("li", {}, `${reason}: ${fmt(count)}행`)))
        : h("p", { class: "hint" }, "제외된 행이 없습니다."),
      h("h4", {}, "컬럼 매핑"),
      h(
        "table",
        {},
        ...Object.entries(r.column_mapping || {}).map(([std, orig]) =>
          h("tr", {}, h("th", {}, std), h("td", {}, orig)),
        ),
      ),
    );

    const previewRows = info.preview || [];
    const candidates = [
      { key: "회차" },
      { key: "n1" }, { key: "n2" }, { key: "n3" }, { key: "n4" }, { key: "n5" }, { key: "n6" },
      { key: "bonus", label: "보너스" },
      { key: "drwNoDate", label: "추첨일" },
    ];
    const first = previewRows[0] || {};
    const columns = candidates.filter((c) => c.key in first);
    renderTable($("preview-table"), previewRows, columns);
  }

  function clearReport() {
    $("report-box").hidden = true;
    $("report-body").replaceChildren();
    $("preview-table").replaceChildren();
  }

  function showMapping(detail) {
    const box = $("mapping");
    const selects = new Map();
    const columns = detail.columns || [];
    const rows = (detail.missing || []).map((std) => {
      const select = h(
        "select",
        {},
        h("option", { value: "" }, "(선택)"),
        ...columns.map((c) => h("option", { value: c }, c)),
      );
      selects.set(std, select);
      return h("label", {}, `${std} 에 해당하는 컬럼`, select);
    });
    const errorLine = h("p", { class: "error" });
    const form = h(
      "form",
      {
        onsubmit: (event) => {
          event.preventDefault();
          const mapping = {};
          for (const [std, select] of selects) {
            if (select.value) mapping[std] = select.value;
          }
          if (Object.keys(mapping).length < selects.size) {
            errorLine.textContent = "필수 컬럼을 모두 지정하세요.";
            return;
          }
          const previous = (state.source && state.source.mapping) || {};
          state.source = { ...state.source, mapping: { ...previous, ...mapping } };
          if (state.source.kind === "upload") state.uploadSpec = state.source;
          loadData();
        },
      },
      ...rows,
      h("button", { type: "submit", class: "btn primary" }, "이 매핑으로 불러오기"),
      errorLine,
    );
    box.replaceChildren(h("p", {}, `${detail.message}.`), form);
    box.hidden = false;
  }

  function hideMapping() {
    $("mapping").hidden = true;
    $("mapping").replaceChildren();
  }

  function setRoundBounds(min, max) {
    for (const id of ["round-from", "round-to"]) {
      const input = $(id);
      input.min = min;
      input.max = max;
    }
    $("round-from").value = min;
    $("round-to").value = max;
  }

  // ------------------------------------------------------------------
  // 대시보드
  // ------------------------------------------------------------------
  function plot(id, data, layout = {}) {
    const el = $(id);
    if (!window.Plotly) {
      el.textContent = "차트 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인하세요.";
      return;
    }
    Plotly.react(
      el,
      data,
      {
        margin: { l: 44, r: 12, t: 44, b: 40 },
        paper_bgcolor: "rgba(0,0,0,0)",
        plot_bgcolor: "rgba(0,0,0,0)",
        font: { family: "system-ui, sans-serif", size: 12, color: "#1f2937" },
        autosize: true,
        ...layout,
      },
      { responsive: true, displayModeBar: false },
    );
  }

  function barChart(id, xs, ys, title, extra = {}) {
    plot(
      id,
      [{ type: "bar", x: xs, y: ys, marker: { color: "#64748b" }, hovertemplate: "%{x}: %{y}<extra></extra>" }],
      { title, ...extra },
    );
  }

  function refreshDashboard() {
    if (!state.ready) return;
    clearTimeout(state.timer);
    state.timer = setTimeout(loadStats, 200);
  }

  async function loadStats() {
    const seq = ++state.statsSeq;
    const body = {
      source: state.source,
      round_from: intOrNull($("round-from")),
      round_to: intOrNull($("round-to")),
      include_bonus: $("freq-bonus").checked,
      recent_n: intOrNull($("recent-n")) ?? 15,
      top_n: intOrNull($("top-n")) ?? 10,
    };
    try {
      const stats = await api("/api/stats", body);
      if (seq !== state.statsSeq) return; // 더 최신 요청이 이미 나갔으면 무시
      $("dash-error").textContent = "";
      renderStats(stats);
    } catch (err) {
      if (seq === state.statsSeq) $("dash-error").textContent = err.message;
    }
  }

  function renderStats(s) {
    $("kpi-draws").textContent = fmt(s.summary.draws);
    $("kpi-latest").textContent = `${fmt(s.summary.latest_round)}회`;
    $("kpi-mean").textContent = s.summary.sum_mean.toFixed(1);
    $("kpi-std").textContent = s.summary.sum_std.toFixed(1);
    $("kpi-ac").textContent = s.summary.ac_mean.toFixed(2);

    // 1. 출현 빈도
    const freq = s.frequency;
    plot(
      "chart-freq",
      [
        {
          type: "bar",
          x: freq.map((r) => String(r["번호"])),
          y: freq.map((r) => r["출현횟수"]),
          marker: { color: freq.map((r) => ballColor(r["번호"])) },
          hovertemplate: "%{x}번: %{y}회<extra></extra>",
        },
      ],
      { title: "번호별 출현 횟수", xaxis: { type: "category" }, yaxis: { title: "횟수" } },
    );
    const freqCols = [{ key: "번호" }, { key: "출현횟수" }, { key: "출현률(%)" }];
    renderTable($("tbl-top"), s.top, freqCols);
    renderTable($("tbl-bottom"), s.bottom, freqCols);

    // 2. 미출현 주기
    plot(
      "chart-gap",
      [
        {
          type: "bar",
          x: s.gap.map((g) => String(g.number)),
          y: s.gap.map((g) => g.gap),
          marker: { color: s.gap.map((g) => (g.absent_recent ? "#e11d48" : "#64748b")) },
          hovertemplate: "%{x}번: 미출현 %{y}회차<extra></extra>",
        },
      ],
      {
        title: `번호별 현재 미출현 회차 수 (빨강: 최근 ${s.recent_n}회차 동안 미출현)`,
        xaxis: { type: "category" },
        yaxis: { title: "미출현 회차" },
      },
    );
    $("absent-text").textContent = s.absent_recent.length
      ? `최근 ${s.recent_n}회차 미출현 번호: ${s.absent_recent.map(pad).join(", ")}`
      : `최근 ${s.recent_n}회차 동안 모든 번호가 한 번 이상 출현했습니다.`;
    renderTable($("tbl-longest"), s.longest, [
      { key: "number", label: "번호" },
      { key: "gap", label: "미출현 회차" },
    ]);

    // 3. 조합 패턴
    barChart("chart-oe", s.odd_even.map((r) => r["구분"]), s.odd_even.map((r) => r["비율(%)"]), "홀짝 비율 분포 (%)");
    barChart("chart-lh", s.low_high.map((r) => r["구분"]), s.low_high.map((r) => r["비율(%)"]), "고저 비율 분포 (%)");

    const sum = s.sum;
    plot(
      "chart-sum",
      [{ type: "histogram", x: sum.values, nbinsx: 30, marker: { color: "#64748b" } }],
      {
        title: "6개 번호 합계 분포",
        shapes: [
          {
            type: "rect",
            xref: "x",
            yref: "paper",
            x0: sum.lower,
            x1: sum.upper,
            y0: 0,
            y1: 1,
            fillcolor: "rgba(34,197,94,0.18)",
            line: { width: 0 },
          },
        ],
        annotations: [
          {
            x: (sum.lower + sum.upper) / 2,
            y: 1,
            yref: "paper",
            yanchor: "bottom",
            showarrow: false,
            text: `μ±σ: ${Math.round(sum.lower)}~${Math.round(sum.upper)}`,
          },
        ],
      },
    );
    $("sum-caption").textContent =
      `μ=${sum.mean.toFixed(1)}, σ=${sum.std.toFixed(1)}, 10~90분위 ${Math.round(sum.p10)}~${Math.round(sum.p90)}, ` +
      `μ±σ 구간 포함 비율 ${sum.within_ratio.toFixed(1)}%`;

    barChart("chart-cons", s.consecutive.map((r) => r["구분"]), s.consecutive.map((r) => r["비율(%)"]), "연번 쌍 개수 분포 (%)");

    barChart(
      "chart-digit",
      s.last_digit.map((r) => String(r["끝수"])),
      s.last_digit.map((r) => r["출현횟수"]),
      "끝수(일의 자리) 출현 횟수",
      { xaxis: { type: "category" } },
    );
    $("digit-caption").textContent = `같은 끝수가 2개 이상 포함된 회차 비율: ${s.same_last_digit_ratio.toFixed(1)}%`;

    barChart("chart-ac", s.ac.map((r) => r["구분"]), s.ac.map((r) => r["횟수"]), "AC값 분포 (회차 수)");
  }

  function applyDefaultFilters(d) {
    $("sum-min").value = d.sum_min;
    $("sum-max").value = d.sum_max;
  }

  // ------------------------------------------------------------------
  // 추천기
  // ------------------------------------------------------------------
  function buildGrid(container, which) {
    container.replaceChildren(
      ...NUMS.map((n) =>
        h(
          "button",
          {
            type: "button",
            class: "ball-chip",
            style: `background:${ballColor(n)}`,
            "data-n": n,
            "data-which": which,
            "aria-label": `${n}번`,
          },
          pad(n),
        ),
      ),
    );
    container.addEventListener("click", (event) => {
      const chip = event.target.closest(".ball-chip");
      if (!chip) return;
      const n = Number(chip.dataset.n);
      const set = which === "fixed" ? state.fixed : state.excluded;
      if (set.has(n)) set.delete(n);
      else set.add(n);
      syncGrids();
      updateValidation();
    });
  }

  function syncGrids() {
    for (const chip of document.querySelectorAll(".ball-chip")) {
      const n = Number(chip.dataset.n);
      const set = chip.dataset.which === "fixed" ? state.fixed : state.excluded;
      chip.classList.toggle("on", set.has(n));
    }
    $("fixed-count").textContent = `${state.fixed.size}/${MAX_FIXED}`;
    $("excluded-count").textContent = `${state.excluded.size}/${MAX_EXCLUDED}`;
  }

  function validateConstraints() {
    const errors = [];
    const fixed = [...state.fixed];
    const excluded = [...state.excluded];
    if (fixed.length > MAX_FIXED) errors.push(`고정수는 최대 ${MAX_FIXED}개까지 지정할 수 있습니다.`);
    if (excluded.length > MAX_EXCLUDED) errors.push(`제외수는 최대 ${MAX_EXCLUDED}개까지 지정할 수 있습니다.`);
    const overlap = fixed.filter((n) => state.excluded.has(n)).sort((a, b) => a - b);
    if (overlap.length) errors.push(`고정수와 제외수가 겹칩니다: [${overlap.join(", ")}]`);
    if (45 - excluded.length < PICK) errors.push("제외수가 너무 많아 6개 번호를 구성할 수 없습니다.");
    return errors;
  }

  function updateValidation() {
    const errors = validateConstraints();
    $("reco-errors").replaceChildren(...errors.map((m) => h("p", { class: "error" }, m)));
    $("generate").disabled = errors.length > 0 || !state.ready;
  }

  function setRecoStatus(text, isError = false) {
    const el = $("reco-status");
    el.textContent = text;
    el.className = isError ? "error" : "hint";
  }

  function showModeParams() {
    const mode = document.querySelector('input[name="mode"]:checked').value;
    $("params-a").hidden = mode !== "A";
    $("params-b").hidden = mode !== "B";
    $("params-c").hidden = mode !== "C";
  }

  function syncColdScheme() {
    const scheme = document.querySelector('input[name="cold-scheme"]:checked').value;
    $("cold-tau").disabled = scheme === "sqrt";
  }

  function buildRecoBody() {
    const mode = document.querySelector('input[name="mode"]:checked').value;
    const scheme = document.querySelector('input[name="cold-scheme"]:checked').value;
    return {
      source: state.source,
      mode,
      n_games: Number($("n-games").value),
      include_bonus: $("reco-bonus").checked,
      params: {
        freq_weight: Number($("freq-weight").value),
        cold_scheme: scheme,
        cold_tau: Number($("cold-tau").value),
        smoothing: Number($("smoothing").value),
        similarity_boost: Number($("similarity").value),
      },
      fixed: [...state.fixed].sort((a, b) => a - b),
      excluded: [...state.excluded].sort((a, b) => a - b),
      filters: {
        sum_min: intOrNull($("sum-min")),
        sum_max: intOrNull($("sum-max")),
        odd_min: intOrNull($("odd-min")) ?? 1,
        odd_max: intOrNull($("odd-max")) ?? 5,
        low_min: intOrNull($("low-min")) ?? 1,
        low_max: intOrNull($("low-max")) ?? 5,
        min_ac: intOrNull($("min-ac")) ?? 0,
        max_consecutive: intOrNull($("max-consec")) ?? 5,
      },
      max_iter: intOrNull($("max-iter")) ?? 10000,
      seed: null,
    };
  }

  async function generate() {
    if (!state.ready || validateConstraints().length) return;
    $("generate").disabled = true;
    setRecoStatus("조건을 만족하는 조합을 찾는 중…");
    try {
      const result = await api("/api/recommend", buildRecoBody());
      state.result = result;
      renderGames(result);
      setRecoStatus("");
    } catch (err) {
      setRecoStatus(err.message, true);
    } finally {
      updateValidation();
    }
  }

  function ball(n) {
    return h("span", { class: "lotto-ball", style: `background:${ballColor(n)}` }, pad(n));
  }

  function renderGames(res) {
    $("reco-empty").hidden = true;
    $("reco-output").hidden = false;
    const fixedText = res.fixed.length ? res.fixed.map(pad).join(", ") : "없음";
    const excludedText = res.excluded.length ? res.excluded.map(pad).join(", ") : "없음";
    $("reco-summary").textContent = `모드 ${res.mode} · 고정수 ${fixedText} · 제외수 ${excludedText}`;

    $("reco-warning").replaceChildren(
      res.relaxed_count > 0
        ? h(
            "div",
            { class: "card warning-card" },
            `${res.relaxed_count}개 게임은 엄격한 필터를 만족하는 조합을 max_iter 내에 찾지 못해 조건을 완화했습니다. ` +
              "필터 값을 조정하면 더 엄격한 조합을 얻을 수 있습니다.",
          )
        : null,
    );

    $("games").replaceChildren(
      ...res.games.map((g) => {
        const m = g.metrics;
        return h(
          "div",
          { class: "game-box" },
          h("b", {}, `게임 ${g.index} [${g.mode}]`),
          "  ",
          ...g.numbers.map(ball),
          h(
            "div",
            { class: "game-meta" },
            `합계 ${m.합계} · 홀${m.홀수}:짝${m.짝수} · 저${m.저번호}:고${m.고번호} · AC ${m.AC} · 연번 ${m.연번쌍}쌍`,
          ),
          g.relax_level > 0 ? h("div", { class: "game-warn" }, `⚠️ 완화 단계 ${g.relax_level}`) : null,
        );
      }),
    );

    const rows = res.games.map((g) => ({
      게임: g.index,
      모드: g.mode,
      번호: g.numbers.map(pad).join(" "),
      합계: g.metrics.합계,
      홀수: g.metrics.홀수,
      짝수: g.metrics.짝수,
      저번호: g.metrics.저번호,
      고번호: g.metrics.고번호,
      AC: g.metrics.AC,
      연번쌍: g.metrics.연번쌍,
      완화단계: g.relax_level,
      경고: g.violations.join(", "),
    }));
    const keys = Object.keys(rows[0] || {});
    renderTable($("tbl-games"), rows, keys.map((k) => ({ key: k })));
  }

  async function exportGames(format) {
    if (!state.result) return;
    const payload = {
      format,
      games: state.result.games.map((g) => ({
        numbers: g.numbers,
        mode: g.mode,
        relax_level: g.relax_level,
        violations: g.violations,
      })),
    };
    try {
      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(typeof data.detail === "string" ? data.detail : "내보내기에 실패했습니다.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = h("a", {
        href: url,
        download: format === "xlsx" ? "lotto_recommendations.xlsx" : "lotto_recommendations.txt",
      });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      setRecoStatus(err.message, true);
    }
  }

  // ------------------------------------------------------------------
  // 탭 / 초기화
  // ------------------------------------------------------------------
  function initTabs() {
    for (const btn of document.querySelectorAll(".tab")) {
      btn.addEventListener("click", () => {
        for (const b of document.querySelectorAll(".tab")) b.classList.toggle("active", b === btn);
        for (const panel of document.querySelectorAll(".tabpanel")) panel.hidden = panel.id !== btn.dataset.tab;
      });
    }
  }

  function initSource() {
    for (const radio of document.querySelectorAll('input[name="source"]')) {
      radio.addEventListener("change", onSourceChange);
    }
    $("file-input").addEventListener("change", onFileChosen);
    $("demo-regen").addEventListener("click", () => {
      state.source = { kind: "demo", demo_seed: randomSeed() };
      loadData();
    });
  }

  function initDashboard() {
    for (const id of ["round-from", "round-to", "recent-n", "top-n"]) {
      $(id).addEventListener("change", refreshDashboard);
    }
    $("freq-bonus").addEventListener("change", refreshDashboard);
  }

  function initReco() {
    buildGrid($("grid-fixed"), "fixed");
    buildGrid($("grid-excluded"), "excluded");
    syncGrids();

    for (const radio of document.querySelectorAll('input[name="mode"]')) {
      radio.addEventListener("change", showModeParams);
    }
    for (const radio of document.querySelectorAll('input[name="cold-scheme"]')) {
      radio.addEventListener("change", syncColdScheme);
    }
    $("freq-weight").addEventListener("input", (e) => {
      $("fw-val").textContent = Number(e.target.value).toFixed(2);
    });
    $("cold-tau").addEventListener("input", (e) => {
      $("tau-val").textContent = Number(e.target.value).toFixed(1);
    });
    $("similarity").addEventListener("input", (e) => {
      $("boost-val").textContent = Number(e.target.value).toFixed(1);
    });
    showModeParams();
    syncColdScheme();

    $("generate").addEventListener("click", generate);
    $("dl-xlsx").addEventListener("click", () => exportGames("xlsx"));
    $("dl-txt").addEventListener("click", () => exportGames("txt"));
    updateValidation();
  }

  function init() {
    initTabs();
    initSource();
    initDashboard();
    initReco();
    loadData();
  }

  init();
})();
