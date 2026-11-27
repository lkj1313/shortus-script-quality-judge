// v2 판정 파이프라인
//   0단계 규칙 검사 → 1단계 구조 분석(LLM, 단위마다 core/background) → 2단계 질문 답(LLM)
//   → 판정표(코드: B·C·D) → 인용 검증(코드) → 집계(코드)
// A·E·D2는 v1처럼 LLM이 단계를 정한다.

import { overallVerdict } from "../aggregate.ts";
import type { LlmConfig } from "../config.ts";
import { invalidResult } from "../invalid.ts";
import { askValidated, emptyUsage } from "../judge.ts";
import { loadCriteria } from "../prompts.ts";
import { orderInversions, ruleSignals } from "../rules.ts";
import type { Analysis, JudgeResult, Judgment, ScriptFile } from "../types.ts";
import { decideB, decideC, decideD } from "./decide.ts";
import { ANALYSIS_SYSTEM_V2, analysisUserV2, judgeSystemV2, judgeUserV2 } from "./prompts.ts";
import type { V2Answers } from "./types.ts";
import { validateAnalysisV2, validateAnswers } from "./validate.ts";

const norm = (s: string) => s.replace(/[\s"'“”‘’「」『』.,…·!?()\[\]-]/g, "");

/** LLM이 인용한 문장이 실제 원문·대본에 있는지 확인한다 (공백·문장부호 차이는 무시). 판정은 바꾸지 않고 기록만 한다. */
export function checkQuotes(script: ScriptFile, answers: Pick<V2Answers, "B">) {
  const src = norm(script.source);
  const scr = norm(script.sections.map((s) => s.text).join(""));
  const failed: string[] = [];
  let total = 0;
  for (const f of answers.B.findings) {
    if (f.script_quote) {
      total += 1;
      if (!scr.includes(norm(f.script_quote))) failed.push(`S${f.section} 대본 인용 불일치: ${f.script_quote.slice(0, 40)}`);
    }
    if (f.source_quote) {
      total += 1;
      if (!src.includes(norm(f.source_quote))) failed.push(`S${f.section} 원문 인용 불일치: ${f.source_quote.slice(0, 40)}`);
    }
  }
  return { total, verified: total - failed.length, failed };
}

/** 저장된 질문 답에 판정표를 다시 적용한다. 판정표를 바꾼 뒤 LLM을 부르지 않고 재계산할 때 쓴다. */
export function applyDecisionTable(answers: V2Answers, analysis: Analysis): Judgment {
  return {
    A: answers.A,
    B: decideB(answers.B.findings),
    C: decideC(answers.C, analysis),
    D: decideD(answers.D),
    D2: answers.D2,
    E: answers.E,
  };
}

export async function judgeScriptV2(
  script: ScriptFile,
  opts: { cfg: LlmConfig | null; rulesOnly?: boolean },
): Promise<JudgeResult & { warnings: string[] }> {
  const criteriaVersion = loadCriteria().version;
  const signals = ruleSignals(script);
  const usage = emptyUsage();
  const base = { id: script.id, judgeVersion: "v2" as const, criteriaVersion, signals, usage, createdAt: new Date().toISOString() };
  if (opts.rulesOnly || !opts.cfg) {
    return { ...base, mode: "rules-only", model: null, verdict: null, items: null, advisory: null, analysis: null, warnings: [] };
  }
  const cfg = opts.cfg;

  const a = await askValidated<Analysis>(cfg, ANALYSIS_SYSTEM_V2, analysisUserV2(script), (raw) => validateAnalysisV2(raw, script.sections.length), usage);
  if (a.errors.length) return invalidResult(base, cfg.model, "analysis", a.errors, null);
  signals.orderInversions = orderInversions(a.value.section_map);

  const q = await askValidated<V2Answers>(cfg, judgeSystemV2(), judgeUserV2(script, a.value, signals), validateAnswers, usage);
  if (q.errors.length) return invalidResult(base, cfg.model, "judgment", q.errors, a.value);
  const judgment = applyDecisionTable(q.value, a.value);
  const quoteChecks = checkQuotes(script, q.value);

  const { D2, ...items } = judgment;
  return {
    ...base,
    mode: "full",
    model: cfg.model,
    verdict: overallVerdict(judgment),
    items,
    advisory: { D2 },
    analysis: a.value,
    answers: q.value,
    quoteChecks,
    warnings: [...a.errors.map((e) => `분석: ${e}`), ...q.errors.map((e) => `질문 답: ${e}`), ...quoteChecks.failed],
  };
}
