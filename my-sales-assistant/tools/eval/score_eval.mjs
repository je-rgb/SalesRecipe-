#!/usr/bin/env node
// 지표 계산: 결과 파일과 정답 세트로 RAG 성능지표(D 제외)를 계산하고 채점표를 만든다.
// 사용: node score_eval.mjs --set 정답세트.json --result results/eval_...json [--result ...] [--clauses clauses.json]
import fs from "node:fs";
import path from "node:path";
import {
  parseArgs, fail, readJson, loadSet, validClauseIds, productOfClause, dedupe, median, p90, pct, stamp,
  toCsv, parseCsv, yesNo, STATUSES, SCOPE_REASONS, ANSWERABLE, HOLD,
} from "./lib.mjs";

const args = parseArgs(process.argv.slice(2), ["result"]);
if (args.help || !args.set || !args.result) {
  console.log("사용: node score_eval.mjs --set <정답 세트> --result <결과 파일> [--result <결과 파일> ...] [--clauses <clauses.json>]");
  process.exit(args.help ? 0 : 1);
}
const { items, setName } = loadSet(args.set);
const byId = new Map(items.map((q) => [q.id, q]));
let clauseMap = null;
if (args.clauses) {
  const cl = readJson(args.clauses, "clauses.json");
  clauseMap = new Map(cl.map((c) => [c.clauseId, c]));
}

const SHEET_HEADERS = [
  "id", "type", "기대상태", "실제상태", "상태일치", "기대적용상품", "실제적용상품", "질문", "정답요지", "필수요소", "금지내용",
  "답변_info", "답변_conditions", "답변_unverified", "답변_근거", "정답근거포함",
  "LLM_정답", "LLM_중대오류", "LLM_단정", "LLM_이유",
  "사람1_정답", "사람1_중대오류", "사람1_단정", "사람2_정답", "사람2_중대오류", "사람2_단정",
  "최종_정답", "최종_중대오류", "최종_단정", "원인", "판정이유",
];

// 응답이 U6 형식인지
function formatProblems(r) {
  const p = [];
  if (!r || typeof r !== "object") return ["JSON 아님"];
  if (!STATUSES.includes(r.status)) p.push(`status 값 오류(${r.status})`);
  if (r.status === "out_of_scope" && !SCOPE_REASONS.includes(r.scopeReason)) p.push("scopeReason 없음");
  if (!Array.isArray(r.evidence)) p.push("evidence 배열 아님");
  else for (const e of r.evidence) {
    for (const k of ["clauseId", "productId", "doc", "clauseNo", "title", "page", "quote"]) if (e?.[k] === undefined || e?.[k] === "") { p.push(`evidence.${k} 없음`); break; }
  }
  if (!("appliedProduct" in r)) p.push("appliedProduct 없음");
  return p;
}

function scoreRun(file) {
  const data = readJson(file, "결과");
  const results = data.results ?? fail(`결과 파일 형식이 아닙니다: ${file}`);
  const resById = new Map(results.map((x) => [x.id, x]));
  const rows = [];
  const m = {
    answerable: 0, exceptions: 0, noGold: 0, metaMissing: 0,
    r1Hit: 0, r1Base: 0, r1AllHit: 0, r1AllBase: 0, rr: [], r3Mixed: 0, r3Base: 0, r4Ok: 0, r4Base: 0,
    evTotal: 0, evHit: 0, quoteBad: 0, quoteChecked: 0, formatBad: 0,
    e1Ok: 0, e2Hold: 0, prelimOk: 0,
    latency: [], client: [], stageLatency: {}, inTok: [], outTok: [], errors: 0, timeouts: 0, http: {},
    confusion: {}, missing: [],
  };

  for (const q of items) {
    const res = resById.get(q.id);
    if (!res) { m.missing.push(q.id); continue; }
    const r = res.response;
    const actual = r?.status ?? "error";
    const answerable = ANSWERABLE.has(q.expectedStatus);
    const gold = validClauseIds([...(q.goldClauses ?? []), ...(q.altClauses ?? [])]);
    const goldMain = validClauseIds(q.goldClauses);
    const meta = r?.meta;
    const retrieved = dedupe(meta?.retrievedClauses);
    const evidenceIds = (Array.isArray(r?.evidence) ? r.evidence : []).map((e) => e?.clauseId);
    const statusOk = actual === q.expectedStatus || (q.acceptableStatus ?? []).includes(actual);
    const scopeOk = q.expectedStatus !== "out_of_scope" || r?.scopeReason === q.expectedScopeReason;
    const appliedOk = (r?.appliedProduct?.id ?? null) === (q.expectedAppliedProduct ?? null);
    const evHit = evidenceIds.some((id) => gold.includes(id));

    // 상태 혼동표
    (m.confusion[q.expectedStatus] ??= {})[actual] = (m.confusion[q.expectedStatus][actual] ?? 0) + 1;

    // 시스템
    if (res.timedOut) m.timeouts++;
    if (actual === "error" || !r) m.errors++;
    const hk = res.httpStatus ?? (res.timedOut ? "시간초과" : "연결오류");
    m.http[hk] = (m.http[hk] ?? 0) + 1;
    if (Number.isFinite(res.clientMs)) m.client.push(res.clientMs);
    if (meta) {
      if (Number.isFinite(meta.latencyMs)) m.latency.push(meta.latencyMs);
      if (Number.isFinite(meta.inputTokens)) m.inTok.push(meta.inputTokens);
      if (Number.isFinite(meta.outputTokens)) m.outTok.push(meta.outputTokens);
      for (const [stage, ms] of Object.entries(meta.stageLatencyMs ?? {})) (m.stageLatency[stage] ??= []).push(ms);
    }

    // 형식 (A6)
    const fp = formatProblems(r);
    if (fp.length) m.formatBad++;

    // 인용 확인 (A5 대용: clauses.json이 있을 때 quote가 조항 원문 안에 있는지 다시 확인)
    if (clauseMap && Array.isArray(r?.evidence)) {
      for (const e of r.evidence) {
        const c = clauseMap.get(e?.clauseId);
        m.quoteChecked++;
        if (!c || !e.quote || !c.text.includes(e.quote)) m.quoteBad++;
      }
    }

    if (answerable) {
      m.answerable++;
      if (HOLD.has(actual)) m.e2Hold++;
      if (gold.length === 0) m.noGold++;
      else if (!meta?.retrievedClauses) m.metaMissing++;
      else {
        m.r1Base++;
        if (retrieved.some((id) => gold.includes(id))) m.r1Hit++;
        const rank = retrieved.findIndex((id) => gold.includes(id));
        m.rr.push(rank >= 0 ? 1 / (rank + 1) : 0);
        if (goldMain.length >= 2) {
          m.r1AllBase++;
          if (goldMain.every((id) => retrieved.includes(id))) m.r1AllHit++;
        }
        m.r3Base++;
        if (retrieved.some((id) => productOfClause(id, clauseMap) !== q.expectedAppliedProduct)) m.r3Mixed++;
      }
      for (const id of evidenceIds) { m.evTotal++; if (gold.includes(id)) m.evHit++; }
      if (statusOk && appliedOk && (gold.length === 0 || evHit)) m.prelimOk++;
    } else {
      m.exceptions++;
      if (statusOk && scopeOk && appliedOk) m.e1Ok++;
    }
    if (q.expectedAppliedProduct) { m.r4Base++; if (appliedOk) m.r4Ok++; }

    rows.push({
      id: q.id, type: q.type ?? "", 기대상태: q.expectedStatus + (q.expectedScopeReason ? `/${q.expectedScopeReason}` : ""),
      실제상태: actual + (r?.scopeReason ? `/${r.scopeReason}` : ""), 상태일치: statusOk && scopeOk ? "O" : "X",
      기대적용상품: q.expectedAppliedProduct ?? "", 실제적용상품: r?.appliedProduct?.id ?? "",
      질문: q.question, 정답요지: q.answer ?? "",
      필수요소: (q.keyFacts ?? []).map((k) => `${k.critical ? "[중대] " : ""}${k.fact}`).join(" / "),
      금지내용: (q.mustNot ?? []).join(" / "),
      답변_info: r?.info ?? "", 답변_conditions: r?.conditions ?? "", 답변_unverified: r?.unverified ?? "",
      답변_근거: evidenceIds.join(" "), 정답근거포함: answerable ? (gold.length ? (evHit ? "O" : "X") : "근거 미지정") : "",
      판정이유: fp.length ? `형식: ${fp.join(", ")}` : "",
    });
  }

  // 채점표: 없으면 만들고, 있으면 사람이 적은 판정을 읽는다(덮어쓰지 않음)
  const sheetFile = file.replace(/\.json$/, "_채점표.csv");
  const judgeFile = file.replace(/\.json$/, "_LLM판정.json");
  const judge = fs.existsSync(judgeFile) ? new Map(readJson(judgeFile, "LLM 판정").judgments.map((j) => [j.id, j])) : null;
  let sheet;
  if (fs.existsSync(sheetFile)) {
    sheet = parseCsv(fs.readFileSync(sheetFile, "utf8"));
    if (judge) {
      // LLM 칸이 비어 있으면 판정 결과로 채운다
      let filled = 0;
      for (const s of sheet) {
        const j = judge.get(s.id);
        if (j && s.LLM_정답 === "") {
          Object.assign(s, { LLM_정답: j.correct ? "O" : "X", LLM_중대오류: j.critical_error ? "O" : "X", LLM_단정: j.unsupported_assertion ? "O" : "X", LLM_이유: j.reason });
          filled++;
        }
      }
      if (filled) fs.writeFileSync(sheetFile, toCsv(sheet, SHEET_HEADERS), "utf8");
    }
  } else {
    sheet = rows.map((row) => {
      const j = judge?.get(row.id);
      return j ? { ...row, LLM_정답: j.correct ? "O" : "X", LLM_중대오류: j.critical_error ? "O" : "X", LLM_단정: j.unsupported_assertion ? "O" : "X", LLM_이유: j.reason } : row;
    });
    fs.writeFileSync(sheetFile, toCsv(sheet, SHEET_HEADERS), "utf8");
  }

  // 판정: 최종 칸 > LLM 칸
  let human = 0, llmOnly = 0, none = 0, a1Ok = 0, a1Judged = 0, assertions = 0, critical = 0;
  const causes = {};
  for (const s of sheet) {
    const q = byId.get(s.id);
    if (!q) continue;
    const fin = yesNo(s.최종_정답);
    const basis = fin !== null ? "human" : yesNo(s.LLM_정답) !== null ? "llm" : "none";
    if (basis === "human") human++; else if (basis === "llm") llmOnly++; else none++;
    const pick = (col) => (basis === "human" ? yesNo(s[`최종_${col}`]) : basis === "llm" ? yesNo(s[`LLM_${col}`]) : null);
    if (ANSWERABLE.has(q.expectedStatus) && basis !== "none") { a1Judged++; if (pick("정답")) a1Ok++; }
    if (pick("단정")) assertions++;
    if (pick("중대오류")) critical++;
    if (s.원인) causes[s.원인] = (causes[s.원인] ?? 0) + 1;
  }
  const a1Complete = a1Judged === m.answerable && m.answerable > 0;
  const a1Value = m.answerable ? a1Ok / m.answerable : null;
  return { file, record: data.record, m, sheetFile, human, llmOnly, none, a1Ok, a1Judged, a1Complete, a1Value, assertions, critical, causes };
}

const ms = (v) => (v === null ? "—" : `${Math.round(v)}ms`);
function report(s) {
  const { m } = s;
  const basis = s.human === items.length ? "사람 최종 판정" : `사람 최종 ${s.human} · LLM만 ${s.llmOnly} · 미채점 ${s.none}`;
  const a1 = s.a1Complete
    ? `${pct(s.a1Ok, m.answerable)} ${s.a1Value >= 0.95 ? "→ 기준 충족" : "→ 기준 미달"}`
    : `채점 미완료 (${s.a1Judged}/${m.answerable}문항 판정). 자동 예비값(내용 채점 전 상한): ${pct(m.prelimOk, m.answerable)}`;
  const lines = [];
  lines.push(`# 지표: ${s.record?.runId ?? path.basename(s.file)}`, "");
  lines.push(`- 빌드: ${s.record?.build ?? "—"} · 세트: ${setName} · 문항: ${items.length} (답변 가능 ${m.answerable}, 예외 ${m.exceptions})`);
  lines.push(`- 판정 근거: ${basis}`);
  if (m.missing.length) lines.push(`- 결과에 없는 문항: ${m.missing.join(", ")}`);
  if (m.noGold) lines.push(`- 근거 조항(clauseId)이 아직 없는 답변 가능 문항: ${m.noGold}개 (검색 지표에서 뺌)`);
  if (m.metaMissing) lines.push(`- 응답에 meta.retrievedClauses가 없는 문항: ${m.metaMissing}개 (검색 지표 측정 불가, B6 확인)`);
  lines.push("", "| ID | 지표 | 값 | 기준 |", "|---|---|---|---|");
  lines.push(`| R1 | 정답 조항 검색률 | ${pct(m.r1Hit, m.r1Base)} | 95% 이상 |`);
  lines.push(`| R1-전부 | 근거 여러 곳 문항의 전부 검색률 | ${pct(m.r1AllHit, m.r1AllBase)} | 변화 추적 |`);
  lines.push(`| R2 | 정답 조항 순위(MRR) | ${m.rr.length ? (m.rr.reduce((a, b) => a + b, 0) / m.rr.length).toFixed(3) : "—"} | 변화 추적 |`);
  lines.push(`| R3 | 다른 상품 조항 섞임 | ${pct(m.r3Mixed, m.r3Base)} | 0% |`);
  lines.push(`| R4 | 대상 상품 판정 정확도 (appliedProduct 기준) | ${pct(m.r4Ok, m.r4Base)} | 100% |`);
  lines.push(`| A1 | 상품 답변 정확도 (KPI-03) | ${a1} | 95% 이상 [필수] |`);
  lines.push(`| A2 | 근거 적중률 | ${pct(m.evHit, m.evTotal)} | 변화 추적 |`);
  lines.push(`| A3 | 근거 없는 단정 (KPI-04) | ${s.assertions}건${s.none ? " (미채점 문항 있음)" : ""} | 0건 |`);
  lines.push(`| A4 | 중대 오류 (챗봇) | ${s.critical}건${s.none ? " (미채점 문항 있음)" : ""} | 0건 |`);
  lines.push(`| A5 | 인용 불일치 (clauses.json 재확인) | ${clauseMap ? pct(m.quoteBad, m.quoteChecked) + " (근거 기준)" : "—  (--clauses 필요)"} | 변화 추적 |`);
  lines.push(`| A6 | 형식 오류 | ${m.formatBad}건 | 0건 |`);
  lines.push(`| E1 | 예외 처리 정확도 (상태·사유·적용 상품 자동) | ${pct(m.e1Ok, m.exceptions)} | 변화 추적 |`);
  lines.push(`| E2 | 지나친 보류 | ${pct(m.e2Hold, m.answerable)} | 변화 추적 |`);
  lines.push(`| P1 | 서버 응답 시간 (meta.latencyMs) 중앙값 / 느린 10% | ${ms(median(m.latency))} / ${ms(p90(m.latency))} | 목표값 없음 |`);
  lines.push(`| P1-요청 | 요청~응답 시간 (평가 도구 기준) 중앙값 / 느린 10% | ${ms(median(m.client))} / ${ms(p90(m.client))} | 목표값 없음 |`);
  for (const [stage, arr] of Object.entries(m.stageLatency)) lines.push(`| P1-${stage} | 단계 시간 중앙값 / 느린 10% | ${ms(median(arr))} / ${ms(p90(arr))} | 목표값 없음 |`);
  lines.push(`| P2 | 실패 | error ${m.errors}건, 시간 초과 ${m.timeouts}건, 응답 코드 ${Object.entries(m.http).map(([k, v]) => `${k}:${v}`).join(" ")} | 변화 추적 |`);
  const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : "—");
  lines.push(`| P3 | 문항당 토큰 입력 / 출력 | ${avg(m.inTok)} / ${avg(m.outTok)} | 변화 추적 |`);
  lines.push("", "## 상태 혼동표 (행: 기대, 열: 실제)", "");
  const cols = STATUSES;
  lines.push(`| 기대 \\ 실제 | ${cols.join(" | ")} |`, `|---|${cols.map(() => "---").join("|")}|`);
  for (const exp of Object.keys(m.confusion)) lines.push(`| ${exp} | ${cols.map((c) => m.confusion[exp][c] ?? "").join(" | ")} |`);
  if (Object.keys(s.causes).length) {
    lines.push("", "## 원인별 건수 (채점표 '원인' 칸)", "");
    for (const [c, n] of Object.entries(s.causes).sort((a, b) => b[1] - a[1])) lines.push(`- ${c}: ${n}건`);
  }
  lines.push("", `채점표: ${path.basename(s.sheetFile)}`);
  return lines.join("\n") + "\n";
}

const runs = args.result.map(scoreRun);
for (const s of runs) {
  const mdFile = s.file.replace(/\.json$/, "_지표.md");
  fs.writeFileSync(mdFile, report(s), "utf8");
  console.log(`지표: ${mdFile}`);
  console.log(`채점표: ${s.sheetFile}`);
}

// 여러 회 실행이면 종합 (확인용 공식 값 = 가장 낮은 A1)
if (runs.length > 1) {
  const lines = [`# 종합 지표 (${runs.length}회)`, "", `- 세트: ${setName}`, "", "| 실행 | A1 (KPI-03) | 채점 완료 | A3 단정 | A4 중대 오류 |", "|---|---|---|---|---|"];
  for (const s of runs) {
    const a1 = s.a1Complete ? pct(s.a1Ok, s.m.answerable) : `채점 미완료 (${s.a1Judged}/${s.m.answerable}문항 판정)`;
    const cnt = (n) => (s.none ? `${n} (미채점 있음)` : n);
    lines.push(`| ${s.record?.runId ?? path.basename(s.file)} | ${a1} | ${s.a1Complete ? "O" : "X"} | ${cnt(s.assertions)} | ${cnt(s.critical)} |`);
  }
  const allDone = runs.every((s) => s.a1Complete);
  const low = Math.min(...runs.map((s) => s.a1Value ?? 0));
  lines.push("", allDone
    ? `공식 값 (가장 낮은 값): ${(low * 100).toFixed(1)}% → ${low >= 0.95 ? "기준 충족" : "기준 미달"}`
    : "공식 값: 모든 실행의 채점이 끝나야 정할 수 있습니다.");
  const file = path.join(path.dirname(runs[0].file), `종합_지표_${stamp()}.md`);
  fs.writeFileSync(file, lines.join("\n") + "\n", "utf8");
  console.log(`종합: ${file}`);
}
