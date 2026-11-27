// v2 프롬프트. v1과 같은 기준 문서·기준점 사례를 쓰되, B·C·D는 단계 대신 질문에 답하게 한다.
// 1단계 구조 분석에는 구성 단위마다 core/background 표시를 추가한다.

import { ANALYSIS_SYSTEM, analysisUser, judgeSystem, numberedScript, numberedSource } from "../prompts.ts";
import type { Analysis, RuleSignals, ScriptFile } from "../types.ts";
import { CHANGE_TYPES } from "./types.ts";

/** 바꿀 문장이 v1 프롬프트에 없으면(=v1이 바뀌었으면) 조용히 넘어가지 않고 멈춘다 */
export function mustReplace(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`v2 프롬프트 생성 실패: v1 프롬프트에서 문장을 찾지 못함 → ${from.slice(0, 40)}…`);
  return text.replace(from, to);
}

export const ANALYSIS_SYSTEM_V2 = `${ANALYSIS_SYSTEM}

추가 규칙 (v2):
- main_units의 각 단위에 role을 붙인다.
  - "core": 원문의 핵심 목적에 직접 답하는 본론. 빠지면 원문이 어떤 콘텐츠인지나 핵심 메시지가 달라진다.
  - "background": 본론에 덧붙인 배경, 사례, 전망, 출시 예정, 부가 정보. 빠져도 원문이 어떤 콘텐츠이고 핵심 메시지가 무엇인지 그대로 전달된다.
- role_reason에 그렇게 본 이유를 한 문장으로 적는다.`;

export function analysisUserV2(script: ScriptFile): string {
  return mustReplace(
    analysisUser(script),
    '"core": "독자가 이 단위에서 얻어야 할 핵심" }',
    '"core": "독자가 이 단위에서 얻어야 할 핵심", "role": "core 또는 background", "role_reason": "이유" }',
  );
}

export function judgeSystemV2(): string {
  const step1 = mustReplace(
    judgeSystem(),
    "아래 평가 기준에 따라 항목 A, B, C, D, D2, E를 판정한다. 전체 판정은 내지 않는다(프로그램이 계산한다).",
      "아래 평가 기준을 참고해 A, E, D2는 판정하고, B, C, D는 단계를 정하지 말고 정해진 질문에만 답한다. B·C·D의 단계와 전체 판정은 프로그램이 규칙에 따라 계산한다.",
  );
  return mustReplace(
    step1,
    "출력은 JSON 객체 하나다. 다른 글은 쓰지 않는다.",
    "기준점 사례는 사람이 확정한 단계다. B·C·D에서는 단계를 쓰지 말고, 그 사례들이 어떤 사실 때문에 그 단계가 됐는지를 참고해 질문에 정확히 답한다.\n출력은 JSON 객체 하나다. 다른 글은 쓰지 않는다.",
  );
}

export function judgeUserV2(script: ScriptFile, analysis: Analysis, signals: RuleSignals): string {
  return `## 원문 (문단 번호 P)
${numberedSource(script)}

## 대본 (섹션 번호 S · 쇼더스 역할 라벨)
${numberedScript(script)}

## 0단계 규칙 검사 신호 (판정이 아니라 참고용)
${JSON.stringify(signals, null, 2)}

## 1단계 구조 분석
${JSON.stringify(analysis, null, 2)}

## 질문과 출력 JSON 형식
A, E, D2는 단계를 판정한다. B, C, D는 질문에 답한다(true/false는 JSON 불리언).

{
  "A": { "level": "PASS|WARNING|FAIL", "sections": [], "reason": "..." },
  "B": { "findings": [
    { "section": S번호,
      "script_quote": "대본 문장 그대로",
      "source_quote": "원문 문장 그대로",
      "change_type": "${CHANGE_TYPES.join(" | ")} 중 하나",
      "listener_understands_differently": "대본을 들은 시청자가 원문과 다르게 이해하는가 (시제·양태가 바뀌어도 전달 의미가 같으면 false)",
      "target_judgment_changes": "change_type이 적용대상_예외일 때만 의미. 그 변경 때문에 시청자가 '누가·무엇이 이 규칙·조건의 대상인가'를 다르게 판단하게 되는가. 대상 판단이 실제로 달라지지 않는 사소한 예외면 false. 다른 유형이면 false",
      "affects_core_judgment": "제품 구매, 인물·사건 평가 같은 시청자의 핵심 판단이 바뀌는가",
      "corrected_elsewhere": "다른 섹션이 이 내용을 바로잡는가",
      "explanation": "무엇이 어떻게 달라졌나 한두 문장" } ] },
  "C": {
    "has_core_message": "영상만 보고 시청자가 얻는 핵심 메시지가 있는가",
    "purpose_preserved": "대본만 본 시청자가 원문이 어떤 콘텐츠인지(1단계의 핵심 목적) 바르게 아는가. 원문이 여러 대상을 소개하는 글인데 한 대상 이야기로 바뀌는 등 콘텐츠의 성격이 바뀌면 false",
    "lost_units": ["대본에서 핵심이 전달되지 않은 1단계 구성 단위 id. core·background 상관없이 빠진 것을 모두 적는다"],
    "unanswered_own_question": "대본이 스스로 꺼낸 질문이나 문제에 답하지 않고 끝나는가",
    "sections": [관련 섹션 번호],
    "explanation": "..." },
  "D": {
    "first_section_topic": "첫 섹션(S1)만 들은 시청자가 떠올릴 이 영상의 주제를 한 문장으로",
    "topic_relation": "same | subtopic_or_side | different — S1만 들은 시청자가 '무엇에 관한 영상인지'(다루는 대상·사안)를 바르게 아는가. 영상의 결론이나 세부까지 알 필요는 없다. S1이 그 대상·사안을 말하면 same이고, 사안의 발단이나 뒤에서 해결책을 소개할 문제 제기, 배경 상황으로 시작해도 같은 대상·사안이면 same. S1만 들으면 영상이 다른 대상·사안(곁가지)에 관한 것처럼 들리고 실제 대상·사안은 뒤 섹션에서 처음 드러나면 subtopic_or_side (예: 신제품 출시를 다루는 영상이 업계 일반 통계로 시작해 시장 동향 영상처럼 들림). 전혀 다른 사안으로 오해하게 되면 different",
    "misleads_topic": "첫 섹션 때문에 시청자가 영상의 주제를 잘못 이해하게 되는가",
    "unexplained_terms": ["S1에 나오는, 맥락으로도 무엇인지 알 수 없는 고유명사·전문어. 일반 시청자가 아는 것은 넣지 않는다"],
    "missing_subject": "S1에서 누가·무엇이 주어인지 빠져 무엇에 관한 말인지 알 수 없는가",
    "hard_to_follow": "S1이 한 번 듣고는 이해하기 어려운 문장인가",
    "explanation": "..." },
  "D2": { "level": "PASS|WARNING", "sections": [1], "reason": "...", "alternative": "WARNING이면 원문의 재료로 만든 첫 섹션 문장, PASS면 빈 문자열" },
  "E": { "level": "PASS|WARNING|FAIL", "sections": [S번호], "reason": "..." }
}
B의 findings에는 원문과 달라진 곳 중 의미가 달라졌을 수 있는 곳과 시제·양태가 바뀐 곳을 적는다. 없으면 빈 배열이다.`;
}
