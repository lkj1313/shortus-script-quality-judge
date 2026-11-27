// v2.1 판정표. B·C는 v2 판정표를 그대로 쓰고, D만 새 질문 답으로 판정한다.
// 기준은 v3.3 D 그대로다.
//   FAIL    첫 섹션 때문에 주제를 잘못 이해하게 된다.
//   WARNING 첫 섹션만으로는 주제를 알기 어렵다(설명 없는 고유명사, 빠진 주어, 곁가지로 시작, 한 번에 안 들리는 문장 등). 뒤 섹션에서 풀린다.
//   PASS    첫 섹션으로 주제를 바르게 알 수 있다.

import type { Analysis, ItemJudgment, Judgment, Level } from "../types.ts";
import { decideB, decideC } from "../v2/decide.ts";
import type { DAnswerV21, V21Answers } from "./types.ts";

export function decideDV21(d: DAnswerV21): ItemJudgment {
  const trace: string[] = [`원문의 핵심 사건·문제: "${d.core_issue}" / 첫 섹션만 들으면: "${d.first_section_understanding}"`];
  let level: Level = "PASS";
  if (d.other_topic_risk === "misleads" && !d.resolved_later) {
    level = "FAIL";
    trace.push("② 다른 주제로 이해하게 되고 뒤 섹션에서도 풀리지 않음 → FAIL");
  } else {
    if (!d.core_graspable) {
      level = "WARNING";
      trace.push("① 첫 섹션만으로 핵심 사건·문제를 파악할 수 없음 → WARNING");
    }
    if (d.other_topic_risk !== "none") {
      level = "WARNING";
      trace.push(`② 다른 주제로 오해할 수 있음(${d.other_topic_risk}), 뒤 섹션에서 풀림 → WARNING`);
    }
    if (d.unexplained_terms.length) {
      level = "WARNING";
      trace.push(`③ 설명 없는 고유명사·전문어: ${d.unexplained_terms.join(", ")} → WARNING`);
    }
    if (d.missing_subject) {
      level = "WARNING";
      trace.push("③ 주어가 빠져 무엇에 관한 말인지 알기 어려움 → WARNING");
    }
    if (d.hard_to_follow) {
      level = "WARNING";
      trace.push("③ 한 번 듣고 이해하기 어려운 문장 → WARNING");
    }
  }
  if (trace.length === 1) trace.push("첫 섹션만으로 핵심 사건·문제를 파악할 수 있고, 오해 가능성·설명 부족 없음 → PASS");
  return { level, sections: level === "PASS" ? [] : [1], reason: d.explanation, trace };
}

/** 저장된 질문 답에 v2.1 판정표를 적용한다 (LLM 호출 없이 재채점할 때도 쓴다) */
export function applyDecisionTableV21(answers: V21Answers, analysis: Analysis): Judgment {
  return {
    A: answers.A,
    B: decideB(answers.B.findings),
    C: decideC(answers.C, analysis),
    D: decideDV21(answers.D),
    D2: answers.D2,
    E: answers.E,
  };
}
