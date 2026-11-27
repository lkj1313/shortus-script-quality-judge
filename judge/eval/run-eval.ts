// 판정기를 라벨 세트에 돌리고 사람 정답(광조 라벨)과 비교한다.
//   node eval/run-eval.ts --set val            검증용 4개 (성능 보고용)
//   node eval/run-eval.ts --set dev            설계용 5개 (디버깅용. 기준점 사례가 프롬프트에 들어 있어 성능 지표로 쓰지 않음)
//   node eval/run-eval.ts --set val --runs 3   같은 대본을 3번 돌려 판정이 흔들리는지 본다
//   node eval/run-eval.ts --set val --rules-only   API 없이 0단계 신호만 확인
//   --judge v1|v2|v2.1 (기본 v1) · --concurrency N (기본 2, 동시에 판정할 대본 수) · --set hold (추가 검증용)
// 결과: results/eval/<set>_<판정기>_<모델>_<시각>/ 에 대본별 JSON, report.md, summary.json

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describeConfig, loadLlmConfig } from "../src/config.ts";
import { judgeScript } from "../src/judge.ts";
import { judgeScriptV2 } from "../src/v2/judge.ts";
import { judgeScriptV21 } from "../src/v2_1/judge.ts";
import { toMarkdown } from "../src/report.ts";
import { JUDGE_VERSIONS, LEVELS } from "../src/types.ts";
import type { JudgeResult, JudgeVersion, Level, ScriptFile } from "../src/types.ts";
import { GOLD_FILES, KEYS, ROOT, SET_NOTES, jaccard, judgedLevel, judgedReason, judgedSections, loadGoldOrEmpty } from "./common.ts";

function arg(name: string, def: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
const setName = arg("set", "val");
const runs = Math.max(1, Number(arg("runs", "1")));
const rulesOnly = process.argv.includes("--rules-only");
const judgeVersion = arg("judge", "v1") as JudgeVersion;
const concurrency = Math.max(1, Number(arg("concurrency", "2")));
if (!JUDGE_VERSIONS.includes(judgeVersion)) {
  console.error(`--judge는 ${JUDGE_VERSIONS.join(", ")} 중 하나입니다 (받은 값: ${judgeVersion})`);
  process.exit(1);
}
const runJudge = { v1: judgeScript, v2: judgeScriptV2, "v2.1": judgeScriptV21 }[judgeVersion];
if (!GOLD_FILES[setName]) {
  console.error(`--set은 dev, val, hold 중 하나여야 합니다 (받은 값: ${setName})`);
  process.exit(1);
}

let cfg: ReturnType<typeof loadLlmConfig> = null;
try {
  cfg = rulesOnly ? null : loadLlmConfig();
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
if (!rulesOnly && !cfg) {
  console.error("LLM_API_KEY(또는 MOONSHOT_API_KEY)가 없습니다. --rules-only로 0단계만 돌리거나 키를 설정하세요.");
  process.exit(1);
}
let loaded: Awaited<ReturnType<typeof loadGoldOrEmpty>>;
try {
  loaded = await loadGoldOrEmpty(setName);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
const { order, gold, hasGold } = loaded;
if (!hasGold) console.error(`${setName} 세트는 사람 정답이 아직 없어 판정만 저장합니다. 채점은 라벨링 뒤 compare.ts로 합니다.`);
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const modelTag = rulesOnly ? "rules-only" : (cfg?.model ?? "none");
const OUT = join(import.meta.dirname, "..", "results", "eval", `${setName}_${judgeVersion}_${modelTag}_${stamp}`);
await mkdir(OUT, { recursive: true });
console.error(`세트 ${setName} (${order.join(", ")}) · 판정기 ${judgeVersion} · ${runs}회 · 동시 ${concurrency} · ${cfg ? describeConfig(cfg) : "규칙 검사만"}`);

// (대본, 실행 번호) 작업을 동시에 concurrency개씩 처리한다. 결과는 실행 번호 자리에 넣어 순서를 지킨다.
const results: Record<string, JudgeResult[]> = Object.fromEntries(order.map((id) => [id, []]));
const scripts: Record<string, ScriptFile> = {};
for (const id of order) scripts[id] = JSON.parse(await readFile(join(ROOT, "data", "scripts", `${id}.json`), "utf-8")) as ScriptFile;
const jobs = order.flatMap((id) => Array.from({ length: runs }, (_, i) => ({ id, k: i + 1 })));
let next = 0;
async function worker() {
  while (next < jobs.length) {
    const { id, k } = jobs[next++];
    try {
      const r = await runJudge(scripts[id], { cfg, rulesOnly });
      results[id][k - 1] = r;
      await writeFile(join(OUT, `${id}_run${k}.json`), JSON.stringify(r, null, 2), "utf-8");
      await writeFile(join(OUT, `${id}_run${k}.md`), toMarkdown(r), "utf-8");
      const shown = r.mode === "invalid" ? "판정 불가" : (r.verdict ?? "규칙만");
      console.error(`  ${id} run${k}: ${shown} (${(r.usage.ms / 1000).toFixed(0)}초)`);
    } catch (e) {
      console.error(`  ${id} run${k}: 실패 — ${(e as Error).message}`);
    }
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
for (const id of order) results[id] = results[id].filter(Boolean);

// ── 지표 ──────────────────────────────────────────────────────────
const L: string[] = [`# 판정기 평가 — ${setName} 세트 (${new Date().toISOString().slice(0, 16)})`, ""];
L.push(`- 판정기 ${judgeVersion} · 대본: ${order.join(", ")} · 대본당 ${runs}회 · ${cfg ? describeConfig(cfg) : "LLM 없이 규칙 검사만"}`);
if (SET_NOTES[setName]) L.push(`- 주의: ${SET_NOTES[setName]}`);
L.push(hasGold ? "- 정답: 광조(사람) 라벨. 판정 비교는 각 대본의 첫 번째 실행 결과로 한다." : "- 사람 정답이 아직 없어 일치 칸은 비어 있다. 라벨링 뒤 compare.ts로 채점한다.", "");

const summary: Record<string, unknown> = { set: setName, judge: judgeVersion, runs, model: cfg?.model ?? null, order };
const unjudged = order.flatMap((id) => results[id].filter((r) => r.mode === "invalid").map((r) => `${id}`));
summary.invalid = unjudged.length;
if (unjudged.length) L.push(`- 판정 불가 ${unjudged.length}건(${unjudged.join(", ")}): LLM 응답이 다시 물어도 형식 검사를 통과하지 못했다. 채점에서는 빼고 비용에는 넣는다.`, "");

if (rulesOnly || order.every((id) => !results[id][0]?.items)) {
  L.push("## 0단계 규칙 신호", "", "| 대본 | 원문 글자 | 짧음 | 비콘텐츠 문구 | 원문에 없는 숫자 |", "|---|---|---|---|---|");
  for (const id of order) {
    const s = results[id][0]?.signals;
    if (s) L.push(`| ${id} | ${s.sourceChars} | ${s.thinSource ? "예" : ""} | ${s.nonContentHits.join(", ")} | ${s.numbersNotInSource.join(", ")} |`);
  }
} else {
  // 1) 판정 일치
  L.push("## 1. 판정 일치 (정답 / 판정기)", "", `| 대본 | ${KEYS.join(" | ")} |`, `|---|${KEYS.map(() => "---").join("|")}|`);
  const agree: Record<string, [number, number]> = Object.fromEntries(KEYS.map((k) => [k, [0, 0]]));
  const disagreements: string[] = [];
  for (const id of order) {
    const r = results[id][0];
    if (!r?.items) continue;
    const cells = KEYS.map((k) => {
      const g = gold[id][k]?.level;
      const p = judgedLevel(r, k);
      if (!g || !p) return "-";
      agree[k][1] += 1;
      if (g === p) agree[k][0] += 1;
      else disagreements.push(`- ${id} ${k}: 정답 ${g} / 판정기 ${p}\n  - 정답 메모: ${gold[id][k]?.note ?? "(없음)"}\n  - 판정기 이유: ${judgedReason(r, k)}`);
      return g === p ? `${g[0]}` : `**${g[0]} / ${p[0]}**`;
    });
    L.push(`| ${id} | ${cells.join(" | ")} |`);
  }
  const itemTotal = ["A", "B", "C", "D", "E", "D2"].reduce((s, k) => [s[0] + agree[k][0], s[1] + agree[k][1]], [0, 0]);
  L.push("", `- 항목(A~E, D2) 일치: ${itemTotal[0]} / ${itemTotal[1]}`);
  L.push(`- 전체 판정 일치: ${agree.overall[0]} / ${agree.overall[1]}`);
  L.push(`- 항목별: ${KEYS.map((k) => `${k} ${agree[k][0]}/${agree[k][1]}`).join(", ")}`);
  summary.agreement = agree;

  // 2) 전체 판정 혼동 행렬
  L.push("", "## 2. 전체 판정 혼동 행렬 (행: 정답, 열: 판정기)", "", "| 정답 \\ 판정기 | PASS | WARNING | FAIL |", "|---|---|---|---|");
  const cm: Record<string, Record<string, number>> = Object.fromEntries(LEVELS.map((g) => [g, Object.fromEntries(LEVELS.map((p) => [p, 0]))]));
  for (const id of order) {
    const r = results[id][0];
    const g = gold[id].overall?.level as Level | undefined;
    if (r?.verdict && g) cm[g][r.verdict] += 1;
  }
  for (const g of LEVELS) L.push(`| ${g} | ${LEVELS.map((p) => cm[g][p]).join(" | ")} |`);
  summary.confusion = cm;

  // 3) 근거 위치 일치: 정답이 PASS가 아닌 칸에서, 판정기가 같은 섹션을 짚었나
  L.push("", "## 3. 근거 위치 일치 (정답이 PASS가 아닌 칸)", "", "| 대본 | 항목 | 정답 섹션 | 판정기 섹션 | 겹침 |", "|---|---|---|---|---|");
  const overlaps: number[] = [];
  for (const id of order) {
    const r = results[id][0];
    if (!r?.items) continue;
    for (const k of ["A", "B", "C", "D", "E", "D2"] as const) {
      const g = gold[id][k];
      if (!g || g.level === "PASS" || g.sections.length === 0) continue;
      const ps = judgedSections(r, k);
      const j = jaccard(g.sections, ps);
      overlaps.push(j);
      L.push(`| ${id} | ${k} | ${g.sections.join(", ")} | ${ps.join(", ") || "-"} | ${j.toFixed(2)} |`);
    }
  }
  if (overlaps.length) L.push("", `- 평균 겹침(Jaccard): ${(overlaps.reduce((a, b) => a + b, 0) / overlaps.length).toFixed(2)} (${overlaps.length}칸)`);
  summary.evidenceOverlap = overlaps;

  // 4) 반복 실행 안정성
  if (runs > 1) {
    let same = 0;
    let total = 0;
    for (const id of order) {
      const rs = results[id].filter((r) => r.items);
      if (rs.length < 2) continue;
      for (const k of KEYS) {
        total += 1;
        if (new Set(rs.map((r) => judgedLevel(r, k))).size === 1) same += 1;
      }
    }
    L.push("", "## 4. 반복 실행 안정성", "", `- ${runs}번 모두 같은 판정이 나온 칸: ${same} / ${total}`);
    summary.stability = { same, total };
  }

  // 5) 비용·시간
  const all = order.flatMap((id) => results[id]).filter((r) => r.mode !== "rules-only");
  const sum = (f: (r: JudgeResult) => number) => all.reduce((a, r) => a + f(r), 0);
  if (all.length) {
    L.push("", "## 5. 비용·시간 (실행 1회 평균)", "");
    L.push(`- 입력 ${Math.round(sum((r) => r.usage.promptTokens) / all.length)} 토큰 · 출력 ${Math.round(sum((r) => r.usage.completionTokens) / all.length)} 토큰 (그중 사고 ${Math.round(sum((r) => r.usage.reasoningTokens) / all.length)}) · ${(sum((r) => r.usage.ms) / all.length / 1000).toFixed(1)}초 · LLM 호출 ${(sum((r) => r.usage.calls) / all.length).toFixed(1)}회`);
    const pin = Number(process.env.LLM_PRICE_INPUT_PER_M ?? NaN);
    const pout = Number(process.env.LLM_PRICE_OUTPUT_PER_M ?? NaN);
    if (Number.isFinite(pin) && Number.isFinite(pout)) {
      const usd = (sum((r) => r.usage.promptTokens) * pin + sum((r) => r.usage.completionTokens) * pout) / 1e6 / all.length;
      L.push(`- 대본 1회 판정 예상 비용: $${usd.toFixed(4)} (LLM_PRICE_* 환경 변수 기준)`);
    }
    summary.usage = { runs: all.length, promptTokens: sum((r) => r.usage.promptTokens), completionTokens: sum((r) => r.usage.completionTokens), ms: sum((r) => r.usage.ms) };
  }

  L.push("", "## 6. 갈린 칸", "", ...(disagreements.length ? disagreements : ["- 없음"]));
}

await writeFile(join(OUT, "report.md"), L.join("\n") + "\n", "utf-8");
await writeFile(join(OUT, "summary.json"), JSON.stringify(summary, null, 2), "utf-8");
console.log(L.join("\n"));
console.error(`\n결과 폴더: ${OUT}`);
