// v2.1 응답 검사. A·B·C·D2·E는 v2 검사를 그대로 쓰고, D만 새 형식으로 검사한다.
// v2 검사 함수는 D를 v2 형식으로 보므로, D 자리에 형식이 맞는 빈 값을 넣어 v2 검사에 넘기고
// 실제 D는 여기서 따로 검사한다. (v2 코드는 비교 실험을 위해 고치지 않는다)

import { validateAnswers } from "../v2/validate.ts";
import { TOPIC_RISKS } from "./types.ts";
import type { DAnswerV21, TopicRisk, V21Answers } from "./types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : []);

function bool(v: unknown, path: string, errs: string[]): boolean {
  if (typeof v === "boolean") return v;
  if (v === "true") return true;
  if (v === "false") return false;
  errs.push(`${path}: true/false여야 함 (받은 값: ${JSON.stringify(v)})`);
  return false;
}

const V2_D_PLACEHOLDER = {
  first_section_topic: "-",
  topic_relation: "same",
  misleads_topic: false,
  unexplained_terms: [],
  missing_subject: false,
  hard_to_follow: false,
  explanation: "",
};

export function validateDV21(raw: unknown, errs: string[]): DAnswerV21 {
  const d = isObj(raw) ? raw : {};
  if (!isObj(raw)) errs.push("D 항목이 없음");
  const risk = str(d.other_topic_risk).trim().toLowerCase();
  if (!(TOPIC_RISKS as readonly string[]).includes(risk)) errs.push(`D.other_topic_risk가 ${TOPIC_RISKS.join("/")} 중 하나가 아님`);
  if (!str(d.core_issue)) errs.push("D.core_issue가 비어 있음");
  if (!str(d.first_section_understanding)) errs.push("D.first_section_understanding이 비어 있음");
  return {
    core_issue: str(d.core_issue),
    first_section_understanding: str(d.first_section_understanding),
    core_graspable: bool(d.core_graspable, "D.core_graspable", errs),
    other_topic_risk: ((TOPIC_RISKS as readonly string[]).includes(risk) ? risk : "none") as TopicRisk,
    resolved_later: bool(d.resolved_later, "D.resolved_later", errs),
    unexplained_terms: strs(d.unexplained_terms),
    missing_subject: bool(d.missing_subject, "D.missing_subject", errs),
    hard_to_follow: bool(d.hard_to_follow, "D.hard_to_follow", errs),
    explanation: str(d.explanation),
  };
}

export function validateAnswersV21(raw: unknown): { value: V21Answers; errors: string[] } {
  const o = isObj(raw) ? raw : {};
  const base = validateAnswers({ ...o, D: V2_D_PLACEHOLDER });
  const errors = isObj(raw) ? [...base.errors] : ["최상위가 JSON 객체가 아님", ...base.errors];
  const D = validateDV21(o.D, errors);
  return { value: { ...base.value, D }, errors };
}
