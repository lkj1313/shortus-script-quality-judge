// 3단계: 전체 판정은 LLM이 아니라 코드로 계산한다 (기준 v3.3 공통 규칙 "전체 판정").
// 사람 라벨 9개가 모두 이 규칙과 같았다.

import { ITEM_KEYS, LEVELS } from "./types.ts";
import type { Judgment, Level } from "./types.ts";

export const worst = (levels: Level[]): Level =>
  levels.reduce<Level>((a, b) => (LEVELS.indexOf(b) > LEVELS.indexOf(a) ? b : a), "PASS");

/** B의 항목 단계는 세부 발견 중 가장 나쁜 단계보다 가벼울 수 없다 (사람 라벨링 방식과 같음). */
export function reconcileB(j: Judgment): Judgment {
  if (j.B.findings.length === 0) return j;
  const fromFindings = worst(j.B.findings.map((f) => f.level));
  const level = worst([j.B.level, fromFindings]);
  const sections = [...new Set([...j.B.sections, ...j.B.findings.map((f) => f.section)])].sort((a, b) => a - b);
  return { ...j, B: { ...j.B, level, sections } };
}

/** D2를 뺀 A~E 중 가장 나쁜 단계. A가 FAIL이면 FAIL. */
export function overallVerdict(j: Judgment): Level {
  if (j.A.level === "FAIL") return "FAIL";
  return worst(ITEM_KEYS.map((k) => j[k].level));
}
