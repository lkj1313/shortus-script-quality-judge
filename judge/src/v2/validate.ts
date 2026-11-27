// v2 응답 검사. v1 검사 코드는 비교 실험을 위해 손대지 않고, 필요한 도우미만 여기 따로 둔다.

import { validateAnalysis } from "../validate.ts";
import { LEVELS } from "../types.ts";
import type { Analysis, ItemJudgment, Level } from "../types.ts";
import { CHANGE_TYPES } from "./types.ts";
import type { BAnswer, ChangeType, V2Answers } from "./types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const nums = (v: unknown): number[] =>
  Array.isArray(v) ? v.map((x) => Number(String(x).replace(/^[SP]/i, ""))).filter((n) => Number.isFinite(n)) : [];
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : []);

function bool(v: unknown, path: string, errs: string[]): boolean {
  if (typeof v === "boolean") return v;
  if (v === "true") return true;
  if (v === "false") return false;
  errs.push(`${path}: true/false여야 함 (받은 값: ${JSON.stringify(v)})`);
  return false;
}

function level(v: unknown, allowed: readonly string[], path: string, errs: string[]): Level {
  const s = str(v).trim().toUpperCase();
  if (allowed.includes(s)) return s as Level;
  errs.push(`${path}: ${allowed.join("/")} 중 하나여야 함 (받은 값: ${JSON.stringify(v)})`);
  return "PASS";
}

function item(o: Obj, key: string, errs: string[], allowed: readonly string[] = LEVELS): ItemJudgment {
  const it = isObj(o[key]) ? (o[key] as Obj) : {};
  if (!isObj(o[key])) errs.push(`${key} 항목이 없음`);
  const reason = str(it.reason);
  if (!reason) errs.push(`${key}.reason이 비어 있음`);
  return { level: level(it.level, allowed, `${key}.level`, errs), sections: nums(it.sections), reason };
}

export function validateAnalysisV2(raw: unknown, sectionCount: number): { value: Analysis; errors: string[] } {
  const r = validateAnalysis(raw, sectionCount);
  const units = isObj(raw) && Array.isArray(raw.main_units) ? raw.main_units.filter(isObj) : [];
  r.value.main_units = r.value.main_units.map((u, i) => {
    const role = str(units[i]?.role).trim().toLowerCase();
    if (role !== "core" && role !== "background") r.errors.push(`main_units[${i}].role이 core/background가 아님`);
    return { ...u, role: role === "background" ? "background" : "core", role_reason: str(units[i]?.role_reason) };
  });
  return r;
}

export function validateAnswers(raw: unknown): { value: V2Answers; errors: string[] } {
  const errs: string[] = [];
  const o = isObj(raw) ? raw : {};
  if (!isObj(raw)) errs.push("최상위가 JSON 객체가 아님");

  const bRaw = isObj(o.B) ? (o.B as Obj) : {};
  if (!isObj(o.B) || !Array.isArray(bRaw.findings)) errs.push("B.findings 배열이 없음");
  const findings: BAnswer[] = (Array.isArray(bRaw.findings) ? bRaw.findings.filter(isObj) : []).map((f, i) => {
    const p = `B.findings[${i}]`;
    const ct = str(f.change_type).trim();
    if (!(CHANGE_TYPES as readonly string[]).includes(ct)) errs.push(`${p}.change_type이 ${CHANGE_TYPES.join("/")} 중 하나가 아님`);
    return {
      section: Number(String(f.section).replace(/^S/i, "")),
      script_quote: str(f.script_quote),
      source_quote: str(f.source_quote),
      change_type: ((CHANGE_TYPES as readonly string[]).includes(ct) ? ct : "기타") as ChangeType,
      listener_understands_differently: bool(f.listener_understands_differently, `${p}.listener_understands_differently`, errs),
      target_judgment_changes: bool(f.target_judgment_changes, `${p}.target_judgment_changes`, errs),
      affects_core_judgment: bool(f.affects_core_judgment, `${p}.affects_core_judgment`, errs),
      corrected_elsewhere: bool(f.corrected_elsewhere, `${p}.corrected_elsewhere`, errs),
      explanation: str(f.explanation),
    };
  });

  const c = isObj(o.C) ? (o.C as Obj) : {};
  if (!isObj(o.C)) errs.push("C 항목이 없음");
  const d = isObj(o.D) ? (o.D as Obj) : {};
  if (!isObj(o.D)) errs.push("D 항목이 없음");
  const rel = str(d.topic_relation).trim();
  if (!["same", "subtopic_or_side", "different"].includes(rel)) errs.push("D.topic_relation이 same/subtopic_or_side/different가 아님");
  if (!str(d.first_section_topic)) errs.push("D.first_section_topic이 비어 있음");

  const d2Raw = isObj(o.D2) ? (o.D2 as Obj) : {};
  const d2 = item(o, "D2", errs, ["PASS", "WARNING"]);
  const alternative = str(d2Raw.alternative);
  if (d2.level === "WARNING" && !alternative) errs.push("D2가 WARNING인데 alternative가 비어 있음");

  const value: V2Answers = {
    A: item(o, "A", errs),
    B: { findings },
    C: {
      has_core_message: bool(c.has_core_message, "C.has_core_message", errs),
      purpose_preserved: bool(c.purpose_preserved, "C.purpose_preserved", errs),
      lost_units: strs(c.lost_units),
      unanswered_own_question: bool(c.unanswered_own_question, "C.unanswered_own_question", errs),
      sections: nums(c.sections),
      explanation: str(c.explanation),
    },
    D: {
      first_section_topic: str(d.first_section_topic),
      topic_relation: (["same", "subtopic_or_side", "different"].includes(rel) ? rel : "same") as V2Answers["D"]["topic_relation"],
      misleads_topic: bool(d.misleads_topic, "D.misleads_topic", errs),
      unexplained_terms: strs(d.unexplained_terms),
      missing_subject: bool(d.missing_subject, "D.missing_subject", errs),
      hard_to_follow: bool(d.hard_to_follow, "D.hard_to_follow", errs),
      explanation: str(d.explanation),
    },
    D2: { level: d2.level as "PASS" | "WARNING", sections: d2.sections, reason: d2.reason, alternative },
    E: item(o, "E", errs),
  };
  return { value, errors: errs };
}
