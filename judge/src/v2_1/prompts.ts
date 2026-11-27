// v2.1 프롬프트. v2 프롬프트에서 두 곳만 바꾼다.
//   1) 원문 제목을 참고 자료로 넣는다 (D에서 핵심 사건·문제를 정할 때만 참고, 본문이 우선)
//   2) D 질문 블록을 새 질문으로 바꾼다
// 1단계 구조 분석과 2단계 system 프롬프트는 v2와 같다.

import type { Analysis, RuleSignals, ScriptFile } from "../types.ts";
import { judgeUserV2, mustReplace } from "../v2/prompts.ts";
import { TOPIC_RISKS } from "./types.ts";

export { ANALYSIS_SYSTEM_V2 as ANALYSIS_SYSTEM_V21, analysisUserV2 as analysisUserV21, judgeSystemV2 as judgeSystemV21 } from "../v2/prompts.ts";

/** start부터 end 직전까지를 바꾼다. 둘 중 하나라도 없으면(=v2가 바뀌었으면) 멈춘다 */
function replaceBetween(text: string, start: string, end: string, to: string): string {
  const i = text.indexOf(start);
  const j = i < 0 ? -1 : text.indexOf(end, i);
  if (i < 0 || j < 0) throw new Error(`v2.1 프롬프트 생성 실패: v2 프롬프트에서 구간을 찾지 못함 → ${start.trim().slice(0, 30)}…`);
  return text.slice(0, i) + to + text.slice(j);
}

const D_BLOCK_V21 = `  "D": {
    "core_issue": "원문의 핵심 사건이나 문제를 한 문장으로(사건이 없는 정보글·후기·에세이는 다루는 핵심 주제). 원문 본문과 1단계 구조 분석을 기준으로 하고, 원문 제목은 참고만 한다. 제목이 과장되거나 본문과 다르면 본문을 따른다",
    "first_section_understanding": "S1만 들은 시청자가 알게 되는 것을 한 문장으로",
    "core_graspable": "① S1만 듣고 위 핵심 사건이나 문제가 무엇인지 파악할 수 있는가. 결론·해결책·세부까지 알 필요는 없다. 핵심 사건이나 문제가 S2 이후에 처음 나오면 false",
    "other_topic_risk": "② ${TOPIC_RISKS.join(" | ")} — S1만 들은 시청자가 이 영상이 다른 주제(곁가지, 다른 사안)에 관한 것이라고 생각할 가능성. none: 다른 주제로 들리지 않음. possible: 다른 주제에 관한 영상으로 들릴 수 있음. misleads: 대부분의 시청자가 다른 주제로 이해하게 됨",
    "resolved_later": "②가 possible·misleads일 때, 뒤 섹션을 들으면 실제 주제가 분명해지는가. ②가 none이면 true",
    "unexplained_terms": ["③ S1을 이해하는 데 필요한데, 무엇인지(무슨 회사·사이트·제도인지) 설명이 없어 일반 시청자가 알 수 없는 고유명사·전문어. 널리 알려진 것은 넣지 않는다"],
    "missing_subject": "③ S1에서 누가·무엇이 주어인지 빠져 무엇에 관한 말인지 알 수 없는가",
    "hard_to_follow": "③ S1이 한 번 듣고는 이해하기 어려운 문장인가",
    "explanation": "..." },
`;

export function judgeUserV21(script: ScriptFile, analysis: Analysis, signals: RuleSignals): string {
  const withTitle = mustReplace(
    judgeUserV2(script, analysis, signals),
    "## 원문 (문단 번호 P)",
    `## 원문 제목 (참고용)
${script.title}
제목은 D에서 원문의 핵심 사건이나 문제를 정할 때 참고만 한다. 수집한 페이지 제목이라 기사 제목이 아닐 수 있고, 과장될 수도 있다. 본문과 다르면 본문을 따른다. 다른 항목의 판정 근거로 쓰지 않는다.

## 원문 (문단 번호 P)`,
  );
  return replaceBetween(withTitle, '  "D": {\n', '  "D2": {', D_BLOCK_V21);
}
