// v2 판정기에서 LLM이 B·C·D에 대해 돌려주는 "질문 답". 단계(PASS/WARNING/FAIL)는 여기에 없다.

import type { ItemJudgment, Judgment } from "../types.ts";

export const CHANGE_TYPES = [
  "사실_변경", // 누가·무엇을·얼마나·언제·왜가 바뀜
  "적용대상_예외", // 규칙·정책·조건의 적용 대상이나 예외가 빠지거나 바뀜
  "민감주장_범위확대", // 광고·건강·법적 주장(유일, 최초, 효능, 보장)의 범위가 넓어짐
  "조건_계산범위", // 수치의 조건, 계산 방식, 산정 범위가 빠지거나 바뀜
  "정도표현", // '일부' 같은 정도·범위 표현이 빠지거나 바뀜
  "시제_양태", // 했다/할 수 있다/할 것이다/결정했다 같은 시제·양태가 바뀜
  "기타",
] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];

/** B: 원문과 달라진 곳 하나마다의 답 */
export interface BAnswer {
  section: number;
  script_quote: string;
  source_quote: string;
  change_type: ChangeType;
  /** 대본을 들은 시청자가 원문과 다르게 이해하는가 */
  listener_understands_differently: boolean;
  /** (적용대상_예외일 때) 그 변경 때문에 시청자가 "누가·무엇이 대상인가"를 다르게 판단하게 되는가. 사소한 예외면 false */
  target_judgment_changes: boolean;
  /** 제품 구매, 인물·사건 평가 같은 핵심 판단이 바뀌는가 */
  affects_core_judgment: boolean;
  /** 다른 섹션이 바로잡는가 */
  corrected_elsewhere: boolean;
  explanation: string;
}

/** C: 대본 전체에 대한 답 */
export interface CAnswer {
  /** 영상만 보고 시청자가 얻는 핵심 메시지가 있는가 */
  has_core_message: boolean;
  /** 시청자가 원문이 어떤 콘텐츠인지(핵심 목적) 바르게 아는가 */
  purpose_preserved: boolean;
  /** 대본에서 핵심이 전달되지 않은 구성 단위 id (1단계 main_units 기준) */
  lost_units: string[];
  /** 대본이 스스로 꺼낸 질문·문제에 답하지 않고 끝나는가 */
  unanswered_own_question: boolean;
  sections: number[];
  explanation: string;
}

/** D: 첫 섹션에 대한 답 */
export interface DAnswer {
  /** 첫 섹션만 들은 시청자가 떠올릴 영상의 주제 (한 문장) */
  first_section_topic: string;
  /** 그 주제와 1단계에서 뽑은 원문 핵심 목적의 관계 */
  topic_relation: "same" | "subtopic_or_side" | "different";
  /** 첫 섹션 때문에 시청자가 주제를 잘못 이해하게 되는가 */
  misleads_topic: boolean;
  /** 맥락으로도 무엇인지 알 수 없는 고유명사·전문어 */
  unexplained_terms: string[];
  /** 누가·무엇이 주어인지 빠져 무엇에 관한 말인지 알 수 없는가 */
  missing_subject: boolean;
  /** 한 번 듣고는 이해하기 어려운 문장인가 */
  hard_to_follow: boolean;
  explanation: string;
}

export interface V2Answers {
  A: ItemJudgment;
  B: { findings: BAnswer[] };
  C: CAnswer;
  D: DAnswer;
  D2: Judgment["D2"];
  E: ItemJudgment;
}
