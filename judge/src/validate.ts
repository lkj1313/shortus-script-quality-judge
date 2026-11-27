// LLM이 돌려준 JSON을 정해진 모양으로 맞춘다. 고칠 수 없는 오류는 목록으로 돌려줘서
// 호출한 쪽이 오류 내용을 붙여 한 번 다시 묻게 한다.

import { LEVELS } from "./types.ts";
import type { Analysis, BFinding, ItemJudgment, Judgment, Level } from "./types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const nums = (v: unknown): number[] =>
  Array.isArray(v) ? v.map((x) => Number(String(x).replace(/^[SP]/i, ""))).filter((n) => Number.isFinite(n)) : [];
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x)) : []);

function level(v: unknown, allowed: readonly string[], path: string, errs: string[]): Level {
  const s = str(v).trim().toUpperCase();
  if (allowed.includes(s)) return s as Level;
  errs.push(`${path}: ${allowed.join("/")} 중 하나여야 함 (받은 값: ${JSON.stringify(v)})`);
  return "PASS";
}

export function validateAnalysis(raw: unknown, sectionCount: number): { value: Analysis; errors: string[] } {
  const errs: string[] = [];
  const o = isObj(raw) ? raw : {};
  if (!isObj(raw)) errs.push("최상위가 JSON 객체가 아님");
  const sp = isObj(o.stated_purpose) ? o.stated_purpose : {};
  const cc = isObj(o.conclusion) ? o.conclusion : {};
  const nc = isObj(o.non_content) ? o.non_content : {};
  const units = Array.isArray(o.main_units) ? o.main_units.filter(isObj) : [];
  if (units.length === 0) errs.push("main_units가 비어 있음");
  const map = Array.isArray(o.section_map) ? o.section_map.filter(isObj) : [];
  const covered = new Set(map.map((m) => Number(m.section)));
  for (let i = 1; i <= sectionCount; i++) if (!covered.has(i)) errs.push(`section_map에 섹션 ${i}이 없음`);
  const value: Analysis = {
    content_type: str(o.content_type),
    stated_purpose: {
      quote: str(sp.quote),
      paragraph: typeof sp.paragraph === "number" ? sp.paragraph : null,
      summary: str(sp.summary),
    },
    conclusion: { quote: str(cc.quote), paragraph: typeof cc.paragraph === "number" ? cc.paragraph : null },
    main_units: units.map((u, i) => ({
      id: str(u.id) || `U${i + 1}`,
      name: str(u.name),
      paragraphs: nums(u.paragraphs),
      core: str(u.core),
    })),
    non_content: { is_non_content: nc.is_non_content === true, reason: str(nc.reason) },
    missing_in_text: str(o.missing_in_text),
    section_map: map.map((m) => ({
      section: Number(m.section),
      paragraphs: nums(m.paragraphs),
      units: strs(m.units),
      claims: strs(m.claims),
    })),
  };
  return { value, errors: errs };
}

function item(o: Obj, key: string, errs: string[], allowed: readonly string[] = LEVELS): ItemJudgment {
  const it = isObj(o[key]) ? (o[key] as Obj) : {};
  if (!isObj(o[key])) errs.push(`${key} 항목이 없음`);
  const reason = str(it.reason);
  if (!reason) errs.push(`${key}.reason이 비어 있음`);
  return { level: level(it.level, allowed, `${key}.level`, errs), sections: nums(it.sections), reason };
}

export function validateJudgment(raw: unknown): { value: Judgment; errors: string[] } {
  const errs: string[] = [];
  const o = isObj(raw) ? raw : {};
  if (!isObj(raw)) errs.push("최상위가 JSON 객체가 아님");

  const bRaw = isObj(o.B) ? (o.B as Obj) : {};
  const findings: BFinding[] = (Array.isArray(bRaw.findings) ? bRaw.findings.filter(isObj) : []).map((f, i) => ({
    section: Number(String(f.section).replace(/^S/i, "")),
    level: level(f.level, ["WARNING", "FAIL"], `B.findings[${i}].level`, errs) as "WARNING" | "FAIL",
    script_quote: str(f.script_quote),
    source_quote: str(f.source_quote),
    issue: str(f.issue),
  }));
  const cRaw = isObj(o.C) ? (o.C as Obj) : {};
  const d2Raw = isObj(o.D2) ? (o.D2 as Obj) : {};
  const d2 = item(o, "D2", errs, ["PASS", "WARNING"]);
  const alternative = str(d2Raw.alternative);
  if (d2.level === "WARNING" && !alternative) errs.push("D2가 WARNING인데 alternative가 비어 있음");

  const value: Judgment = {
    A: item(o, "A", errs),
    B: { ...item(o, "B", errs), findings },
    C: { ...item(o, "C", errs), lost_units: strs(cRaw.lost_units) },
    D: item(o, "D", errs),
    D2: { level: d2.level as "PASS" | "WARNING", sections: d2.sections, reason: d2.reason, alternative },
    E: item(o, "E", errs),
  };
  return { value, errors: errs };
}
