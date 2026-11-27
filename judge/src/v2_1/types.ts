// v2.1: v2에서 D 질문만 바꾼다. B·C·A·E·D2의 답 형식은 v2와 같다.
// v2의 D는 "첫 섹션 주제와 원문 목적의 관계"를 물었고, 관계가 있으면 발단·원인으로 시작해도 same이 돼
// 핵심 사건이 뒤에서야 나오는 대본을 놓쳤다(결정 기록 #28). v2.1은 첫 섹션만 들은 시청자가
// 원문의 핵심 사건이나 문제를 파악할 수 있는지를 직접 묻는다.

import type { V2Answers } from "../v2/types.ts";

export const TOPIC_RISKS = ["none", "possible", "misleads"] as const;
export type TopicRisk = (typeof TOPIC_RISKS)[number];

/** D: 첫 섹션에 대한 답 (v2.1) */
export interface DAnswerV21 {
  /** 원문의 핵심 사건이나 문제 (한 문장). 본문 기준, 제목은 참고만 */
  core_issue: string;
  /** 첫 섹션만 들은 시청자가 알게 되는 것 (한 문장) */
  first_section_understanding: string;
  /** ① 첫 섹션만 듣고 원문의 핵심 사건·문제가 무엇인지 파악할 수 있는가 */
  core_graspable: boolean;
  /** ② 첫 섹션만 들으면 다른 주제(곁가지·다른 사안)에 관한 영상으로 오해할 가능성 */
  other_topic_risk: TopicRisk;
  /** ②의 오해가 뒤 섹션을 들으면 풀리는가 (②가 none이면 true) */
  resolved_later: boolean;
  /** ③ 맥락·설명 부족: 무엇인지 설명이 없어 알 수 없는 고유명사·전문어 */
  unexplained_terms: string[];
  /** ③ 맥락·설명 부족: 누가·무엇이 주어인지 빠짐 */
  missing_subject: boolean;
  /** ③ 맥락·설명 부족: 한 번 듣고 이해하기 어려운 문장 */
  hard_to_follow: boolean;
  explanation: string;
}

export type V21Answers = Omit<V2Answers, "D"> & { D: DAnswerV21 };
