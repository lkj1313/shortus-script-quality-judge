// 판정 파이프라인: 0단계 규칙 검사 → 1단계 구조 분석(LLM) → 2단계 항목 판정(LLM) → 3단계 집계(코드)

import { overallVerdict, reconcileB } from "./aggregate.ts";
import type { LlmConfig } from "./config.ts";
import { invalidResult } from "./invalid.ts";
import { chatJSON } from "./llm.ts";
import { ANALYSIS_SYSTEM, analysisUser, judgeSystem, judgeUser, loadCriteria } from "./prompts.ts";
import { orderInversions, ruleSignals } from "./rules.ts";
import type { Analysis, JudgeResult, Judgment, ScriptFile, Usage } from "./types.ts";
import { validateAnalysis, validateJudgment } from "./validate.ts";

export const emptyUsage = (): Usage => ({ calls: 0, promptTokens: 0, completionTokens: 0, reasoningTokens: 0, ms: 0 });

function addUsage(u: Usage, r: { usage: { promptTokens: number; completionTokens: number; reasoningTokens: number }; ms: number }) {
  u.calls += 1;
  u.promptTokens += r.usage.promptTokens;
  u.completionTokens += r.usage.completionTokens;
  u.reasoningTokens += r.usage.reasoningTokens;
  u.ms += r.ms;
}

/**
 * LLM에 묻고, 모양이 틀리면 무엇이 틀렸는지 알려 주고 한 번 더 묻는다.
 * 두 번째도 틀리면 고칠 수 있는 만큼 고친 값과 오류 목록을 함께 돌려준다.
 * 오류가 남아 있으면 호출한 쪽이 판정하지 않고 판정 불가로 처리한다(invalid.ts).
 */
export async function askValidated<T>(
  cfg: LlmConfig,
  system: string,
  user: string,
  check: (raw: unknown) => { value: T; errors: string[] },
  usage: Usage,
): Promise<{ value: T; errors: string[] }> {
  const first = await chatJSON(cfg, system, user);
  addUsage(usage, first);
  const r1 = check(first.json);
  if (r1.errors.length === 0) return r1;
  const retryUser = `${user}\n\n## 직전 응답의 형식 오류 (고쳐서 다시 출력)\n- ${r1.errors.join("\n- ")}`;
  const second = await chatJSON(cfg, system, retryUser);
  addUsage(usage, second);
  return check(second.json);
}

export interface JudgeOptions {
  cfg: LlmConfig | null;
  rulesOnly?: boolean;
}

export async function judgeScript(script: ScriptFile, opts: JudgeOptions): Promise<JudgeResult & { warnings: string[] }> {
  const criteriaVersion = loadCriteria().version;
  const signals = ruleSignals(script);
  const usage = emptyUsage();
  const base = { id: script.id, judgeVersion: "v1" as const, criteriaVersion, signals, usage, createdAt: new Date().toISOString() };

  if (opts.rulesOnly || !opts.cfg) {
    return { ...base, mode: "rules-only", model: null, verdict: null, items: null, advisory: null, analysis: null, warnings: [] };
  }
  const cfg = opts.cfg;

  // 1단계: 구조 분석
  const a = await askValidated<Analysis>(cfg, ANALYSIS_SYSTEM, analysisUser(script), (raw) => validateAnalysis(raw, script.sections.length), usage);
  if (a.errors.length) return invalidResult(base, cfg.model, "analysis", a.errors, null);
  signals.orderInversions = orderInversions(a.value.section_map);

  // 2단계: 항목 판정
  const j = await askValidated<Judgment>(cfg, judgeSystem(), judgeUser(script, a.value, signals), validateJudgment, usage);
  if (j.errors.length) return invalidResult(base, cfg.model, "judgment", j.errors, a.value);
  const judgment = reconcileB(j.value);

  // 3단계: 집계
  const { D2, ...items } = judgment;
  return {
    ...base,
    mode: "full",
    model: cfg.model,
    verdict: overallVerdict(judgment),
    items,
    advisory: { D2 },
    analysis: a.value,
    warnings: [...a.errors.map((e) => `분석: ${e}`), ...j.errors.map((e) => `판정: ${e}`)],
  };
}
