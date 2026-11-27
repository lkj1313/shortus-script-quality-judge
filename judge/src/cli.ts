// 사용법
//   node src/cli.ts ../data/scripts/s02.json [더 많은 파일...]   LLM 판정 (judge/.env 또는 환경 변수의 LLM_API_KEY 필요)
//   node src/cli.ts --judge v2 ../data/scripts/s02.json          개선 판정기(v2: 질문 답 + 코드 판정표). 기본은 v1
//   node src/cli.ts --judge v2.1 ../data/scripts/s02.json        v2에서 D 질문만 바꾼 판정기
//   node src/cli.ts --rules-only ../data/scripts/*.json          LLM 없이 0단계 규칙 검사만
//   node src/cli.ts --dry-run ../data/scripts/s02.json            프롬프트만 파일로 저장 (API 호출 없음)
// 결과: results/single/<id>_<판정기>.json, .md

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describeConfig, loadLlmConfig } from "./config.ts";
import { judgeScript } from "./judge.ts";
import { ANALYSIS_SYSTEM, analysisUser, judgeSystem } from "./prompts.ts";
import { toMarkdown } from "./report.ts";
import { JUDGE_VERSIONS } from "./types.ts";
import type { JudgeVersion, ScriptFile } from "./types.ts";
import { judgeScriptV2 } from "./v2/judge.ts";
import { judgeScriptV21 } from "./v2_1/judge.ts";
import { ANALYSIS_SYSTEM_V2, analysisUserV2, judgeSystemV2 } from "./v2/prompts.ts";

const args = process.argv.slice(2);
const flags = new Set<string>();
const files: string[] = [];
let judgeVersion: JudgeVersion = "v1";
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--judge") {
    const v = args[++i] as JudgeVersion;
    if (!JUDGE_VERSIONS.includes(v)) {
      console.error(`--judge는 ${JUDGE_VERSIONS.join(", ")} 중 하나입니다.`);
      process.exit(1);
    }
    judgeVersion = v;
  } else if (a.startsWith("--")) flags.add(a);
  else files.push(a);
}
const OUT = join(import.meta.dirname, "..", "results", "single");

if (files.length === 0) {
  console.error("대본 JSON 파일 경로를 주세요. 예: node src/cli.ts ../data/scripts/s02.json");
  process.exit(1);
}
await mkdir(OUT, { recursive: true });

let cfg: ReturnType<typeof loadLlmConfig> = null;
try {
  cfg = loadLlmConfig();
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
const rulesOnly = flags.has("--rules-only") || (!cfg && !flags.has("--dry-run"));
if (!cfg && !flags.has("--rules-only") && !flags.has("--dry-run")) {
  console.error("LLM_API_KEY(또는 MOONSHOT_API_KEY)가 없어 0단계 규칙 검사만 실행합니다.");
}
if (cfg && !rulesOnly && !flags.has("--dry-run")) console.error(`판정기 ${judgeVersion} · LLM: ${describeConfig(cfg)}`);

const run = { v1: judgeScript, v2: judgeScriptV2, "v2.1": judgeScriptV21 }[judgeVersion];

for (const f of files) {
  const script = JSON.parse(await readFile(f, "utf-8")) as ScriptFile;
  if (flags.has("--dry-run")) {
    const p = join(OUT, `${script.id}_${judgeVersion}_prompts.txt`);
    const [sys1, user1, sys2] =
      judgeVersion !== "v1"
        ? [ANALYSIS_SYSTEM_V2, analysisUserV2(script), judgeSystemV2()]
        : [ANALYSIS_SYSTEM, analysisUser(script), judgeSystem()];
    await writeFile(p, `### 1단계 system\n${sys1}\n\n### 1단계 user\n${user1}\n\n### 2단계 system\n${sys2}\n`, "utf-8");
    console.log(`${script.id}: 프롬프트 저장 → ${p}`);
    continue;
  }
  try {
    const r = await run(script, { cfg, rulesOnly });
    await writeFile(join(OUT, `${script.id}_${judgeVersion}.json`), JSON.stringify(r, null, 2), "utf-8");
    await writeFile(join(OUT, `${script.id}_${judgeVersion}.md`), toMarkdown(r), "utf-8");
    const s = r.signals;
    if (r.mode === "invalid") {
      // 판정 불가는 통과가 아니다. 자동 렌더링 스크립트가 오인하지 않게 종료 코드를 2로 둔다.
      process.exitCode = 2;
      console.log(`${script.id} (${judgeVersion}): 판정 불가 — 사람 검토 필요 (${r.invalid?.stage === "analysis" ? "1단계" : "2단계"} 형식 오류 ${r.invalid?.errors.length}개: ${r.invalid?.errors[0] ?? ""})`);
      continue;
    }
    console.log(
      `${script.id} (${judgeVersion}): ${r.verdict ?? "규칙만"}` +
        (r.items ? ` [A ${r.items.A.level} · B ${r.items.B.level} · C ${r.items.C.level} · D ${r.items.D.level} · E ${r.items.E.level} · D2 ${r.advisory?.D2.level}]` : "") +
        ` | 신호: ${s.sourceChars}자${s.thinSource ? "(짧음)" : ""}${s.nonContentHits.length ? `, 비콘텐츠 문구 ${s.nonContentHits.join("/")}` : ""}${s.numbersNotInSource.length ? `, 원문에 없는 숫자 ${s.numbersNotInSource.join("/")}` : ""}`,
    );
  } catch (e) {
    console.error(`${script.id}: 실패 — ${(e as Error).message}`);
    process.exitCode = 1;
  }
}
