// v2.1 판정 파이프라인. v2와 같고 D 질문·판정표만 다르다.
//   0단계 규칙 검사 → 1단계 구조 분석(LLM, v2와 같음) → 2단계 질문 답(LLM, D만 새 질문)
//   → 판정표(코드: B·C는 v2, D는 v2.1) → 인용 검증(코드) → 집계(코드)

import { overallVerdict } from "../aggregate.ts";
import type { LlmConfig } from "../config.ts";
import { invalidResult } from "../invalid.ts";
import { askValidated, emptyUsage } from "../judge.ts";
import { loadCriteria } from "../prompts.ts";
import { orderInversions, ruleSignals } from "../rules.ts";
import type { Analysis, JudgeResult, ScriptFile } from "../types.ts";
import { checkQuotes } from "../v2/judge.ts";
import { validateAnalysisV2 } from "../v2/validate.ts";
import { applyDecisionTableV21 } from "./decide.ts";
import { ANALYSIS_SYSTEM_V21, analysisUserV21, judgeSystemV21, judgeUserV21 } from "./prompts.ts";
import type { V21Answers } from "./types.ts";
import { validateAnswersV21 } from "./validate.ts";

export async function judgeScriptV21(
  script: ScriptFile,
  opts: { cfg: LlmConfig | null; rulesOnly?: boolean },
): Promise<JudgeResult & { warnings: string[] }> {
  const criteriaVersion = loadCriteria().version;
  const signals = ruleSignals(script);
  const usage = emptyUsage();
  const base = { id: script.id, judgeVersion: "v2.1" as const, criteriaVersion, signals, usage, createdAt: new Date().toISOString() };
  if (opts.rulesOnly || !opts.cfg) {
    return { ...base, mode: "rules-only", model: null, verdict: null, items: null, advisory: null, analysis: null, warnings: [] };
  }
  const cfg = opts.cfg;

  const a = await askValidated<Analysis>(cfg, ANALYSIS_SYSTEM_V21, analysisUserV21(script), (raw) => validateAnalysisV2(raw, script.sections.length), usage);
  if (a.errors.length) return invalidResult(base, cfg.model, "analysis", a.errors, null);
  signals.orderInversions = orderInversions(a.value.section_map);

  const q = await askValidated<V21Answers>(cfg, judgeSystemV21(), judgeUserV21(script, a.value, signals), validateAnswersV21, usage);
  if (q.errors.length) return invalidResult(base, cfg.model, "judgment", q.errors, a.value);
  const judgment = applyDecisionTableV21(q.value, a.value);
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
