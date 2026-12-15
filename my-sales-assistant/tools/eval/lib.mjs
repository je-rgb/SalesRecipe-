// 평가 도구 공통 함수. 외부 패키지 없이 Node 18 이상에서 동작한다.
import fs from "node:fs";
import path from "node:path";

export const STATUSES = ["success", "partial", "no_data", "need_info", "unverified", "out_of_scope", "error"];
export const SCOPE_REASONS = ["other_product", "recommendation", "comparison", "underwriting", "non_insurance"];
export const ANSWERABLE = new Set(["success", "partial"]);
export const HOLD = new Set(["unverified", "no_data", "need_info"]);

// --name value 형식. 같은 이름을 여러 번 주면 배열로 모은다.
export function parseArgs(argv, multi = []) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    const val = next === undefined || next.startsWith("--") ? true : (i++, next);
    if (multi.includes(key)) (out[key] ??= []).push(val);
    else out[key] = val;
  }
  return out;
}

export function fail(msg) {
  console.error(`오류: ${msg}`);
  process.exit(1);
}

export function readJson(file, label) {
  if (!file) fail(`${label} 파일을 지정해 주세요.`);
  if (!fs.existsSync(file)) fail(`${label} 파일이 없습니다: ${file}`);
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
  } catch (e) {
    fail(`${label} 파일을 JSON으로 읽지 못했습니다: ${file} (${e.message})`);
  }
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
}

// 정답 세트를 읽고 필수 칸을 확인한다.
export function loadSet(file) {
  const raw = readJson(file, "정답 세트");
  const items = Array.isArray(raw) ? raw : raw.items;
  if (!Array.isArray(items) || items.length === 0) fail("정답 세트가 비어 있거나 배열이 아닙니다.");
  const ids = new Set();
  for (const q of items) {
    for (const k of ["id", "question", "consultProductId", "expectedStatus"]) {
      if (q[k] === undefined || q[k] === "") fail(`정답 세트 문항에 '${k}'가 없습니다: ${JSON.stringify(q).slice(0, 80)}`);
    }
    if (ids.has(q.id)) fail(`정답 세트 문항 id가 겹칩니다: ${q.id}`);
    ids.add(q.id);
    if (!STATUSES.includes(q.expectedStatus)) fail(`${q.id}: expectedStatus 값이 U2 상태가 아닙니다: ${q.expectedStatus}`);
  }
  const first = items[0].id[0];
  const setName = first === "V" ? "확인용" : first === "D" ? "개발용" : "기타";
  return { items, setName };
}

// '?'가 들어간 자리표시 clauseId는 근거로 세지 않는다.
export function validClauseIds(list) {
  return (list ?? []).map((c) => (typeof c === "string" ? c : c?.clauseId)).filter((id) => id && !id.includes("?"));
}

export function productOfClause(clauseId, clauseMap) {
  return clauseMap?.get(clauseId)?.productId ?? String(clauseId).split("-")[0];
}

// 검색 순위 순서를 지키며 같은 clauseId는 처음 것만 남긴다.
export function dedupe(list) {
  const seen = new Set();
  return (list ?? []).filter((x) => (seen.has(x) ? false : (seen.add(x), true)));
}

export function median(nums) {
  const a = nums.filter((n) => Number.isFinite(n)).sort((x, y) => x - y);
  if (a.length === 0) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// 느린 쪽 10% 경계값 (가장 가까운 순위 방식)
export function p90(nums) {
  const a = nums.filter((n) => Number.isFinite(n)).sort((x, y) => x - y);
  if (a.length === 0) return null;
  return a[Math.min(a.length - 1, Math.ceil(a.length * 0.9) - 1)];
}

export const pct = (n, d) => (d ? `${((n / d) * 100).toFixed(1)}% (${n}/${d})` : "측정 불가 (0문항)");

export function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
}

// .env 파일에서 키 하나만 읽는다. 값은 화면에 출력하지 않는다.
export function readEnvKey(name, envFile) {
  if (process.env[name]) return process.env[name];
  if (!envFile || !fs.existsSync(envFile)) return undefined;
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && m[1] === name) return m[2].replace(/^["']|["']$/g, "");
  }
  return undefined;
}

// CSV (엑셀에서 한글이 깨지지 않게 BOM을 붙인다)
export function toCsv(rows, headers) {
  const esc = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [headers.map(esc).join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\r\n") + "\r\n";
}

export function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); if (row.some((x) => x !== "")) rows.push(row); }
  const [head, ...body] = rows;
  return (body ?? []).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

// 채점표의 O/X, 1/0, 예/아니오를 true/false/null로
export function yesNo(v) {
  const s = String(v ?? "").trim().toLowerCase();
  if (["o", "1", "y", "yes", "true", "예", "정답", "있음"].includes(s)) return true;
  if (["x", "0", "n", "no", "false", "아니오", "오답", "없음"].includes(s)) return false;
  return null;
}
