// 판정 결과 하나를 사람이 읽는 마크다운으로 바꾼다.

import { INVALID_NOTE } from "./invalid.ts";
import type { JudgeResult } from "./types.ts";

const NAMES: Record<string, string> = {
  A: "A. 입력 적합성",
  B: "B. 사실 정확성",
  C: "C. 핵심 전달",
  D: "D. 주제 명확성",
  E: "E. 흐름",
};

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function toMarkdown(r: JudgeResult & { warnings?: string[] }): string {
  const head = r.mode === "invalid" ? "판정 불가 (사람 검토)" : `판정 ${r.verdict ?? "(규칙 검사만)"}`;
  const L: string[] = [`## ${r.id} — ${head}`, ""];
  L.push(`- 판정기 ${r.judgeVersion} · 기준 ${r.criteriaVersion} · ${r.mode === "rules-only" ? "LLM 없이 규칙 검사만" : `모델 ${r.model}`}`);
  if (r.mode !== "rules-only") {
    L.push(`- LLM 호출 ${r.usage.calls}회 · 입력 ${r.usage.promptTokens} / 출력 ${r.usage.completionTokens} 토큰 (사고 ${r.usage.reasoningTokens}) · ${(r.usage.ms / 1000).toFixed(1)}초`);
  }
  L.push("");
  if (r.mode === "invalid" && r.invalid) {
    L.push(`**${INVALID_NOTE}**`, "", `남은 형식 오류 (${r.invalid.stage === "analysis" ? "1단계 구조 분석" : "2단계 판정"}):`, ...r.invalid.errors.map((e) => `- ${e}`), "");
  }
  if (r.items) {
    L.push("| 항목 | 판정 | 섹션 | 이유 |", "|---|---|---|---|");
    for (const k of ["A", "B", "C", "D", "E"] as const) {
      const it = r.items[k];
      L.push(`| ${NAMES[k]} | ${it.level} | ${it.sections.join(", ") || "-"} | ${cell(it.reason)} |`);
    }
    if (r.items.B.findings.length) {
      L.push("", "**B 세부 발견**", "", "| 섹션 | 단계 | 대본 | 원문 | 문제 |", "|---|---|---|---|---|");
      for (const f of r.items.B.findings) {
        L.push(`| ${f.section} | ${f.level} | ${cell(f.script_quote)} | ${cell(f.source_quote)} | ${cell(f.issue)} |`);
      }
    }
    if (r.items.C.lost_units.length) L.push("", `C에서 빠진 구성 단위: ${r.items.C.lost_units.join(", ")}`);
    const traced = (["B", "C", "D"] as const).filter((k) => r.items?.[k].trace?.length);
    if (traced.length) {
      L.push("", "**판정 경로 (질문 답 → 판정표)**", "");
      for (const k of traced) for (const t of r.items[k].trace ?? []) L.push(`- ${k}: ${cell(t)}`);
    }
    if (r.quoteChecks) L.push("", `인용 검증: ${r.quoteChecks.verified}/${r.quoteChecks.total} 일치`);
  }
  if (r.advisory) {
    const d2 = r.advisory.D2;
    L.push("", `**개선 권고 · D2 흡인력: ${d2.level}** — ${d2.reason}`);
    if (d2.alternative) L.push(`- 첫 섹션 대안: ${d2.alternative}`);
  }
  const s = r.signals;
  L.push("", "**0단계 규칙 신호**", "");
  L.push(`- 원문 ${s.sourceChars}자${s.thinSource ? " (짧음)" : ""}`);
  if (s.nonContentHits.length) L.push(`- 콘텐츠가 아닐 수 있는 문구: ${s.nonContentHits.join(", ")}`);
  if (s.numbersNotInSource.length) L.push(`- 원문에 없는 숫자: ${s.numbersNotInSource.join(", ")}`);
  for (const o of s.orderInversions) L.push(`- 순서 뒤집힘 후보: ${o.detail}`);
  if (r.mode !== "invalid" && r.warnings?.length) L.push("", "**형식 경고**", ...r.warnings.map((w) => `- ${w}`));
  return L.join("\n") + "\n";
}
