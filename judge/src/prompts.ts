// 프롬프트는 criteria/criteria_v3.3.json과 anchors_dev.json에서 만든다.
// 사람이 라벨링할 때 본 기준 문장과 판정기가 받는 기준 문장이 같도록, 기준을 여기서 다시 쓰지 않는다.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitParagraphs } from "./rules.ts";
import type { Analysis, RuleSignals, ScriptFile } from "./types.ts";

interface CriteriaItem {
  key: string;
  name: string;
  question: string;
  FAIL?: string;
  WARNING: string;
  PASS: string;
  note: string;
  levels?: string[];
}
interface Criteria {
  version: string;
  levels: Array<{ name: string; meaning: string; action: string }>;
  rules: Array<[string, string]>;
  items: CriteriaItem[];
}
interface Anchor {
  id: string;
  item: string;
  level: string;
  script: string;
  source: string;
  why: string;
}

const CRITERIA_DIR = join(import.meta.dirname, "..", "criteria");

export function loadCriteria(): Criteria {
  return JSON.parse(readFileSync(join(CRITERIA_DIR, "criteria_v3.3.json"), "utf-8")) as Criteria;
}

function loadAnchors(): Anchor[] {
  const raw = JSON.parse(readFileSync(join(CRITERIA_DIR, "anchors_dev.json"), "utf-8")) as { anchors: Anchor[] };
  return raw.anchors;
}

export function numberedSource(script: ScriptFile): string {
  return splitParagraphs(script.source)
    .map((p, i) => `[P${i + 1}] ${p}`)
    .join("\n");
}

export function numberedScript(script: ScriptFile): string {
  return script.sections.map((s, i) => `[S${i + 1} · ${s.role}] ${s.text}`).join("\n");
}

function criteriaText(c: Criteria): string {
  const lines: string[] = [`# 평가 기준 ${c.version}`, "", "## 단계"];
  for (const l of c.levels) lines.push(`- ${l.name}: ${l.meaning} (조치: ${l.action})`);
  lines.push("", "## 공통 규칙");
  for (const [n, t] of c.rules) lines.push(`- ${n}: ${t}`);
  lines.push("", "## 항목");
  for (const it of c.items) {
    lines.push(`### ${it.key}. ${it.name}`, `질문: ${it.question}`);
    for (const lv of ["FAIL", "WARNING", "PASS"] as const) {
      const allowed = it.levels ?? ["PASS", "WARNING", "FAIL"];
      const text = it[lv];
      if (allowed.includes(lv) && text) lines.push(`- ${lv}: ${text}`);
    }
    if (it.note) lines.push(`- 참고: ${it.note}`);
    lines.push("");
  }
  return lines.join("\n");
}

function anchorsText(anchors: Anchor[]): string {
  return anchors
    .map(
      (a, i) =>
        `(${i + 1}) 항목 ${a.item} → ${a.level}\n  대본: ${a.script}\n  원문: ${a.source}\n  이유: ${a.why}`,
    )
    .join("\n");
}

// ── 1단계: 구조 분석 ─────────────────────────────────────────────

export const ANALYSIS_SYSTEM = `너는 숏폼 영상 대본을 검수하기 전에 원문의 구조를 정리하는 분석가다.
판정은 하지 않는다. 원문과 대본을 대조해서 사실만 정리한다.
반드시 아래 순서를 지킨다.
1. 원문의 부제·첫 문장·마지막 문단을 먼저 읽고, 원문이 스스로 밝힌 목적과 결론을 원문 문장 그대로 인용한다.
2. 원문이 본론으로 내세운 주요 구성 단위를 뽑는다(목록의 항목, 방법, 논점·고민 지점, 사건의 전개 단계). 단위 안의 수치·예시·부연과 본론에 덧붙인 배경은 단위가 아니다.
   에세이·후기처럼 경험을 나누는 글은 글쓴이가 내린 결론이나 가치관도 주요 구성 단위에 넣는다.
3. 대본 섹션마다 어느 원문 문단(P번호)을 바탕으로 했는지, 어느 단위를 다루는지, 어떤 사실을 주장하는지 적는다.
4. 원문이 콘텐츠가 아닌지(차단·오류·로그인·안내 페이지 등), 원문이 예고했지만 텍스트에 없는 핵심(이미지로만 있는 표 등)이 있는지 적는다.
출력은 JSON 객체 하나다. 다른 글은 쓰지 않는다.`;

export function analysisUser(script: ScriptFile): string {
  return `## 원문 (문단 번호 P)
${numberedSource(script)}

## 대본 (섹션 번호 S · 쇼더스 역할 라벨)
${numberedScript(script)}

## 출력 JSON 형식
{
  "content_type": "알리기 | 추천하기 | 방법 알려 주기 | 비교·고민 나누기 | 홍보하기 | 경험 나누기 | 기타 중 하나",
  "stated_purpose": { "quote": "원문에서 목적을 밝힌 문장 그대로 (없으면 빈 문자열)", "paragraph": 문단 번호 또는 null, "summary": "원문의 핵심 목적 한 문장" },
  "conclusion": { "quote": "원문의 결론 문장 그대로 (없으면 빈 문자열)", "paragraph": 문단 번호 또는 null },
  "main_units": [ { "id": "U1", "name": "단위 이름", "paragraphs": [문단 번호], "core": "독자가 이 단위에서 얻어야 할 핵심" } ],
  "non_content": { "is_non_content": true 또는 false, "reason": "판단 이유" },
  "missing_in_text": "원문이 예고했지만 텍스트에 없는 핵심. 없으면 빈 문자열",
  "section_map": [ { "section": 1, "paragraphs": [문단 번호], "units": ["U1"], "claims": ["이 섹션이 주장하는 사실"] } ]
}
section_map에는 대본의 모든 섹션(S1~S${script.sections.length})을 넣는다.`;
}

// ── 2단계: 항목 판정 ─────────────────────────────────────────────

export function judgeSystem(): string {
  const c = loadCriteria();
  return `너는 숏폼 영상 대본이 렌더링되기 전에 품질을 판정하는 검수자다.
아래 평가 기준에 따라 항목 A, B, C, D, D2, E를 판정한다. 전체 판정은 내지 않는다(프로그램이 계산한다).

판정할 때 지킬 것:
- 대본을 원문과 대조해서 판정한다. 대본만 읽고 판단하지 않는다. 1단계 구조 분석 결과를 활용한다.
- 심각도는 문장이 문법상 어긋나는지가 아니라, 대본을 "들은" 시청자가 실제로 다르게 이해하는지로 가른다.
- 같은 원인은 한 항목에서만 센다(공통 규칙 참고).
- 근거는 대본 섹션 번호(S번호)로 적고, 문제를 지적할 때는 대본 문장과 원문 문장을 그대로 인용한다.
- 규칙·정책·조건을 전하는 대본에서 적용 대상이나 예외가 빠져 시청자가 누가 대상인지 틀리게 알게 되면 B는 FAIL이다.
- 시제·양태가 바뀌었다는 이유만으로 B를 WARNING으로 하지 않는다. 전달되는 의미가 달라졌는지 본다.
- D2는 PASS 또는 WARNING만 쓴다. WARNING이면 원문의 재료로 만든 더 나은 첫 섹션 문장을 alternative에 제안한다.
- 원문 순서와 대본 순서를 대조한다. 0단계 신호의 순서 뒤집힘 후보는 참고만 하고, 실제로 이해를 해치는지 판단한다.

${criteriaText(c)}
## 기준점 사례 (기준을 만들 때 사람이 확정한 판정)
${anchorsText(loadAnchors())}

출력은 JSON 객체 하나다. 다른 글은 쓰지 않는다.`;
}

export function judgeUser(script: ScriptFile, analysis: Analysis, signals: RuleSignals): string {
  return `## 원문 (문단 번호 P)
${numberedSource(script)}

## 대본 (섹션 번호 S · 쇼더스 역할 라벨)
${numberedScript(script)}

## 0단계 규칙 검사 신호 (판정이 아니라 참고용)
${JSON.stringify(signals, null, 2)}

## 1단계 구조 분석
${JSON.stringify(analysis, null, 2)}

## 출력 JSON 형식
{
  "A": { "level": "PASS|WARNING|FAIL", "sections": [], "reason": "..." },
  "B": { "level": "PASS|WARNING|FAIL", "sections": [S번호], "reason": "...",
         "findings": [ { "section": S번호, "level": "WARNING|FAIL", "script_quote": "대본 문장 그대로", "source_quote": "원문 문장 그대로", "issue": "무엇이 어떻게 달라졌나" } ] },
  "C": { "level": "PASS|WARNING|FAIL", "sections": [S번호], "reason": "...", "lost_units": ["빠진 단위 id"] },
  "D": { "level": "PASS|WARNING|FAIL", "sections": [1], "reason": "..." },
  "D2": { "level": "PASS|WARNING", "sections": [1], "reason": "...", "alternative": "WARNING이면 제안 문장, PASS면 빈 문자열" },
  "E": { "level": "PASS|WARNING|FAIL", "sections": [S번호], "reason": "..." }
}
sections에는 문제가 있는 섹션 번호를 넣는다. 문제가 없으면 빈 배열이다.`;
}
