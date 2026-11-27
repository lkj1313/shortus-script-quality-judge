// v2 판정표: LLM의 질문 답을 평가 기준 v3.3 규칙에 따라 단계로 바꾼다.
// 규칙을 바꾸면 이 파일만 고치고, 저장된 답(answers)에 다시 적용하면 된다(LLM 재호출 없음).

import { worst } from "../aggregate.ts";
import type { Analysis, BFinding, ItemJudgment, Level } from "../types.ts";
import type { BAnswer, CAnswer, DAnswer } from "./types.ts";

/** B 판정표 (v3.3 B 기준 + 공통 규칙 "심각도는 들었을 때 기준") */
export function decideBFinding(f: BAnswer): { level: Level; rule: string } {
  if (!f.listener_understands_differently)
    return { level: "PASS", rule: "들은 시청자가 다르게 이해하지 않음 → 문제 아님 (시제·양태 변화 포함, ⑥·④)" };
  if (f.corrected_elsewhere)
    return { level: "WARNING", rule: "다른 섹션이 바로잡음 → WARNING" };
  if (f.change_type === "적용대상_예외") {
    return f.target_judgment_changes
      ? { level: "FAIL", rule: "적용 대상·예외 변경으로 누가 대상인지 판단이 달라짐 → FAIL (#20)" }
      : { level: "WARNING", rule: "적용 대상·예외 변경이지만 대상 판단은 그대로인 사소한 예외 → FAIL 제외, WARNING" };
  }
  if (f.change_type === "민감주장_범위확대")
    return { level: "FAIL", rule: "광고·건강·법적 민감 주장의 범위가 넓어짐 → FAIL" };
  if (f.affects_core_judgment)
    return { level: "FAIL", rule: "핵심 판단(제품·인물·사건)이 바뀜 → FAIL" };
  return { level: "WARNING", rule: "세부가 흐려지거나 틀렸지만 핵심 이해·판단은 그대로 → WARNING" };
}

export function decideB(findings: BAnswer[]): ItemJudgment & { findings: BFinding[] } {
  const decided = findings.map((f) => ({ f, ...decideBFinding(f) }));
  const problems = decided.filter((d) => d.level !== "PASS");
  const level = worst(problems.map((d) => d.level));
  const trace = decided.map((d) => `S${d.f.section} [${d.f.change_type}] ${d.rule}`);
  return {
    level,
    sections: [...new Set(problems.map((d) => d.f.section))].sort((a, b) => a - b),
    reason: problems.length ? problems.map((d) => `S${d.f.section}: ${d.f.explanation}`).join(" / ") : "원문과 다르게 이해될 변경이 없음",
    trace: trace.length ? trace : ["달라진 곳 없음 → PASS"],
    findings: problems.map((d) => ({
      section: d.f.section,
      level: d.level as "WARNING" | "FAIL",
      script_quote: d.f.script_quote,
      source_quote: d.f.source_quote,
      issue: d.f.explanation,
    })),
  };
}

/** C 판정표 (v3.3 C 기준). 1단계에서 background로 표시된 단위가 빠진 건 세부 생략으로 본다. */
export function decideC(c: CAnswer, analysis: Analysis): ItemJudgment & { lost_units: string[] } {
  const coreIds = new Set(analysis.main_units.filter((u) => u.role !== "background").map((u) => u.id));
  const lostCore = c.lost_units.filter((id) => coreIds.has(id));
  const lostBackground = c.lost_units.filter((id) => !coreIds.has(id));
  const trace: string[] = [];
  let level: Level = "PASS";
  if (!c.has_core_message) {
    level = "FAIL";
    trace.push("영상에서 얻을 핵심 메시지가 없음 → FAIL");
  } else if (!c.purpose_preserved) {
    level = "FAIL";
    trace.push("원문의 핵심 목적이 바뀌어 콘텐츠 성격을 잘못 알게 됨 → FAIL");
  } else {
    if (lostCore.length) {
      level = "WARNING";
      trace.push(`핵심(core) 단위 누락 ${lostCore.join(", ")} → WARNING`);
    }
    if (c.unanswered_own_question) {
      level = "WARNING";
      trace.push("대본이 꺼낸 질문·문제에 답하지 않음 → WARNING");
    }
  }
  if (lostBackground.length) trace.push(`배경(background) 단위 누락 ${lostBackground.join(", ")} → 세부 생략, 판정에 반영 안 함`);
  if (!trace.length) trace.push("목적 유지, 핵심 단위 전달, 메시지 완결 → PASS");
  return { level, sections: level === "PASS" ? [] : c.sections, reason: c.explanation, trace, lost_units: lostCore };
}

/** D 판정표 (v3.3 D 기준) */
export function decideD(d: DAnswer): ItemJudgment {
  const trace: string[] = [`첫 섹션 주제: "${d.first_section_topic}" / 원문 목적과의 관계: ${d.topic_relation}`];
  let level: Level = "PASS";
  if (d.misleads_topic) {
    level = "FAIL";
    trace.push("첫 섹션 때문에 주제를 잘못 이해함 → FAIL");
  } else {
    if (d.topic_relation !== "same") {
      level = "WARNING";
      trace.push("첫 섹션이 본 주제가 아닌 곁가지·하위 주제로 시작 → WARNING");
    }
    if (d.unexplained_terms.length) {
      level = "WARNING";
      trace.push(`설명 없는 고유명사·전문어: ${d.unexplained_terms.join(", ")} → WARNING`);
    }
    if (d.missing_subject) {
      level = "WARNING";
      trace.push("주어가 빠져 무엇에 관한 말인지 알기 어려움 → WARNING");
    }
    if (d.hard_to_follow) {
      level = "WARNING";
      trace.push("한 번에 이해하기 어려운 문장 → WARNING");
    }
  }
  if (trace.length === 1) trace.push("첫 섹션으로 주제를 바르게 알 수 있음 → PASS");
  return { level, sections: level === "PASS" ? [] : [1], reason: d.explanation, trace };
}
