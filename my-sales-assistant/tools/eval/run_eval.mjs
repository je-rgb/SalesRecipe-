#!/usr/bin/env node
// 평가 실행: 정답 세트 문항을 답변 API에 하나씩 보내고 응답을 결과 파일에 모은다.
// 사용: node run_eval.mjs --set 정답세트_개발용_v1.0.json --build 이대성 --config run_config.json [--repeat 3]
//        [--url http://localhost:3000/api/answer] [--timeout 40000] [--out results] [--only D-01,D-02]
import fs from "node:fs";
import path from "node:path";
import { parseArgs, fail, readJson, writeJson, loadSet, stamp, toCsv } from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.set) {
  console.log(fs.readFileSync(new URL("./README.md", import.meta.url), "utf8").split("## 2.")[0]);
  console.log("필수: --set <정답 세트>, --build <빌드 이름>. 자세한 사용법은 README.md를 보세요.");
  process.exit(args.help ? 0 : 1);
}
if (!args.build) fail("--build 에 빌드 이름(만든 사람)을 적어 주세요.");

const url = args.url ?? "http://localhost:3000/api/answer";
const timeoutMs = Number(args.timeout ?? 40000); // 서버 시간 제한 30초(B5)보다 조금 길게
const repeat = Number(args.repeat ?? 1);
const outDir = args.out ?? "results";
const config = args.config ? readJson(args.config, "실행 설정") : {};
const { items: allItems, setName } = loadSet(args.set);
const only = args.only ? new Set(String(args.only).split(",").map((s) => s.trim())) : null;
const items = only ? allItems.filter((q) => only.has(q.id)) : allItems;
if (items.length === 0) fail("--only 에 맞는 문항이 없습니다.");
if (!Number.isInteger(repeat) || repeat < 1) fail("--repeat 은 1 이상의 정수여야 합니다.");
if (setName === "확인용" && repeat < 3) {
  console.warn("알림: 확인용 측정은 3회 실행이 기준입니다(RAG 성능지표 3장). 지금은 " + repeat + "회입니다.");
}

async function ask(q) {
  const body = { question: q.question, consultProductId: q.consultProductId, lastProductId: q.lastProductId ?? null };
  const started = performance.now();
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const clientMs = Math.round(performance.now() - started);
    const text = await res.text();
    let response = null, parseError = null;
    try { response = JSON.parse(text); } catch (e) { parseError = e.message; }
    return { request: body, httpStatus: res.status, clientMs, response, parseError, rawText: response ? undefined : text.slice(0, 2000) };
  } catch (e) {
    const clientMs = Math.round(performance.now() - started);
    const timedOut = e.name === "TimeoutError" || e.name === "AbortError";
    return { request: body, httpStatus: null, clientMs, response: null, timedOut, networkError: timedOut ? "시간 초과" : e.message };
  }
}

// 서버가 켜져 있는지 먼저 확인
try {
  await fetch(url, { method: "OPTIONS", signal: AbortSignal.timeout(5000) });
} catch (e) {
  fail(`답변 API에 연결하지 못했습니다: ${url}\n  서버를 켰는지, 주소(--url)가 맞는지 확인해 주세요. (${e.message})`);
}

const when = stamp();
const safeBuild = String(args.build).replace(/[^\p{L}\p{N}_-]/gu, "_");
const written = [];
for (let r = 1; r <= repeat; r++) {
  const runStarted = new Date();
  const results = [];
  for (const [i, q] of items.entries()) {
    process.stdout.write(`[${r}/${repeat}회] ${i + 1}/${items.length} ${q.id} ... `);
    const out = await ask(q);
    results.push({ id: q.id, ...out });
    const st = out.response?.status ?? (out.timedOut ? "시간 초과" : out.networkError ? "연결 오류" : `HTTP ${out.httpStatus}`);
    console.log(`${st} (${out.clientMs}ms)`);
  }
  const file = path.join(outDir, `eval_${safeBuild}_${setName}_${when}${repeat > 1 ? `_r${r}` : ""}.json`);
  const record = {
    runId: path.basename(file, ".json"),
    date: runStarted.toISOString(),
    build: args.build,
    set: setName,
    setFile: path.basename(args.set),
    url,
    repeatIndex: r,
    repeatTotal: repeat,
    questionCount: items.length,
    ...config,
  };
  writeJson(file, { record, results });
  written.push(file);

  // 실행 기록 표에 한 줄 추가 (RAG 성능지표 3장)
  const logFile = path.join(outDir, "실행기록.csv");
  const headers = ["runId", "date", "build", "set", "repeatIndex", "questionCount", "dataVersion", "chunking", "embeddingModel",
    "retrieval", "k", "llmProvider", "llmModel", "temperature", "guideline", "changed"];
  const row = Object.fromEntries(headers.map((h) => [h, record[h] ?? ""]));
  if (fs.existsSync(logFile)) fs.appendFileSync(logFile, toCsv([row], headers).split("\r\n").slice(1).join("\r\n"), "utf8");
  else fs.writeFileSync(logFile, toCsv([row], headers), "utf8");
}

console.log("\n결과 파일:");
for (const f of written) console.log("  " + f);
console.log("\n다음 단계: node score_eval.mjs --set " + args.set + written.map((f) => " --result " + f).join(""));
