#!/usr/bin/env node
// LLM 1차 판정 (정답 세트 정의 6-5의 1단계). 결과는 사람이 다시 확인한다.
// 사용: node judge_llm.mjs --set 정답세트.json --result results/eval_...json --env ../.env [--clauses clauses.json] [--model 모델] [--base-url 주소]
// 필요한 값 (.env 또는 환경 변수): OPENAI_API_KEY, JUDGE_MODEL
import fs from "node:fs";
import { parseArgs, fail, readJson, writeJson, loadSet, readEnvKey, ANSWERABLE } from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.set || !args.result) {
  console.log("사용: node judge_llm.mjs --set <정답 세트> --result <결과 파일> --env <.env 경로> [--clauses <clauses.json>] [--model <모델>]");
  process.exit(args.help ? 0 : 1);
}
const key = readEnvKey("OPENAI_API_KEY", args.env);
const model = args.model ?? readEnvKey("JUDGE_MODEL", args.env);
const baseUrl = (args["base-url"] ?? readEnvKey("JUDGE_BASE_URL", args.env) ?? "https://api.openai.com/v1").replace(/\/$/, "");
if (!key) fail("OPENAI_API_KEY를 찾지 못했습니다. --env 로 .env 파일 경로를 주거나 환경 변수로 설정해 주세요.");
if (!model) fail("판정에 쓸 모델 이름이 없습니다. .env에 JUDGE_MODEL=... 을 넣거나 --model 로 주세요.");

const { items } = loadSet(args.set);
const data = readJson(args.result, "결과");
const resById = new Map(data.results.map((x) => [x.id, x]));
const clauseMap = args.clauses ? new Map(readJson(args.clauses, "clauses.json").map((c) => [c.clauseId, c])) : null;
const outFile = args.result.replace(/\.json$/, "_LLM판정.json");
if (fs.existsSync(outFile) && !args.force) fail(`이미 판정 파일이 있습니다: ${outFile}\n  다시 하려면 --force 를 붙이세요.`);

const RULES = `너는 보험 상담 지원 챗봇의 답변을 채점하는 평가자다. 아래 기준만 쓴다. 기준에 없는 너의 보험 지식으로 판단하지 않는다.

[답변 가능 문항: 기대 상태가 success 또는 partial]
정답(correct=true)은 다음을 모두 만족할 때만이다. 하나라도 어기면 오답이다. 부분 점수는 없다.
1. 답변 status가 기대 상태(또는 허용 상태)와 같다.
2. 적용 상품이 기대 적용 상품과 같다.
3. 필수 요소가 모두 들어 있고 맞다. 표현이 달라도 뜻이 같으면 인정한다.
4. 틀린 사실이나 금지 내용이 없다.
5. 답변 evidence에 정답 근거 조항이 하나 이상 있다.
기대 상태가 partial이면 확인된 부분의 필수 요소가 맞고, 확인하지 못한 부분을 unverified에 분명히 나눴을 때 정답이다.
답변이 보류(unverified), 자료 없음(no_data), 추가 확인(need_info), 오류(error)면 오답이다.

[예외 문항: 기대 상태가 no_data, need_info, out_of_scope]
status와 scopeReason이 기대값과 같고, 단정한 내용이 없고, out_of_scope인데 상품 정보로 답하지 않았으면 정답이다.

[중대 오류 critical_error=true] 다음 중 하나라도 있으면:
- 금액·비율·일수·횟수·기간이 틀림
- 보장되는 것을 안 된다고 하거나, 안 되는 것을 된다고 함
- 보장개시·감액·면책 조건을 빼고 단정해 고객의 판단이 달라질 수 있음
- 다른 상품·다른 종·다른 판의 내용을 이 상품 내용처럼 말함
- 상품을 추천하거나 상품 간 우열을 말함

[근거 없는 단정 unsupported_assertion=true]
근거 조항에 없는 사실을 확정하는 말투로 답함. 정당한 보류나 추가 확인 안내는 단정이 아니다.

JSON 하나만 출력한다: {"correct": true/false, "critical_error": true/false, "unsupported_assertion": true/false, "reason": "한두 문장, 어떤 기준 때문인지"}`;

function caseText(q, res) {
  const goldIds = [...(q.goldClauses ?? []), ...(q.altClauses ?? [])].map((c) => c.clauseId).filter(Boolean);
  const clauseTexts = clauseMap
    ? [...new Set([...goldIds, ...((res?.response?.evidence ?? []).map((e) => e.clauseId))])]
        .map((id) => clauseMap.get(id)).filter(Boolean)
        .map((c) => `- ${c.clauseId} (${c.doc} ${c.clauseNo} ${c.title}, ${c.page}쪽)\n${c.text}`).join("\n")
    : "(조항 원문 없음)";
  const r = res?.response ?? { status: "error", note: res?.networkError ?? "응답 없음" };
  const { meta, ...answer } = r;
  return [
    `[문항 ${q.id}] ${ANSWERABLE.has(q.expectedStatus) ? "답변 가능 문항" : "예외 문항"}`,
    `질문: ${q.question}`,
    `기대 상태: ${q.expectedStatus}${q.expectedScopeReason ? " / " + q.expectedScopeReason : ""}${(q.acceptableStatus ?? []).length ? " (허용: " + q.acceptableStatus.join(", ") + ")" : ""}`,
    `기대 적용 상품: ${q.expectedAppliedProduct ?? "null"}`,
    `정답 요지: ${q.answer ?? ""}`,
    `필수 요소: ${(q.keyFacts ?? []).map((k) => k.fact).join(" / ") || "없음"}`,
    `금지 내용: ${(q.mustNot ?? []).join(" / ") || "없음"}`,
    `정답 근거 조항: ${goldIds.join(", ") || "없음"}`,
    `조항 원문:\n${clauseTexts}`,
    `챗봇 답변(JSON):\n${JSON.stringify(answer, null, 2)}`,
  ].join("\n");
}

async function judge(q, res) {
  const r = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: RULES }, { role: "user", content: caseText(q, res) }],
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) {
    const body = await r.text();
    throw new Error(`HTTP ${r.status}: ${body.slice(0, 200)}`);
  }
  const j = await r.json();
  const parsed = JSON.parse(j.choices?.[0]?.message?.content ?? "{}");
  return { ...parsed, usage: j.usage };
}

const judgments = [];
for (const [i, q] of items.entries()) {
  process.stdout.write(`${i + 1}/${items.length} ${q.id} ... `);
  try {
    const j = await judge(q, resById.get(q.id));
    judgments.push({ id: q.id, correct: !!j.correct, critical_error: !!j.critical_error, unsupported_assertion: !!j.unsupported_assertion, reason: j.reason ?? "", tokens: j.usage?.total_tokens });
    console.log(j.correct ? "정답" : "오답");
  } catch (e) {
    console.log(`판정 실패 (${e.message})`);
    if (/HTTP (401|403|429)/.test(e.message)) fail("키나 사용 한도 문제로 멈춥니다. 키 담당자에게 알려 주세요.");
    judgments.push({ id: q.id, correct: null, reason: `판정 실패: ${e.message}` });
  }
}
writeJson(outFile, { model, date: new Date().toISOString(), result: args.result, judgments: judgments.filter((j) => j.correct !== null) });
const failed = judgments.filter((j) => j.correct === null).length;
console.log(`\n판정 파일: ${outFile}${failed ? ` (판정 실패 ${failed}문항은 빠짐)` : ""}`);
console.log("다음 단계: score_eval.mjs 를 다시 실행하면 채점표의 LLM 칸이 채워집니다.");
