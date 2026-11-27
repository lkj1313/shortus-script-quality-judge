// 판정표 테스트. 설계용 세트에서 사람이 확정한 판정(criteria/anchors_dev.json)을
// "이런 답이면 이 단계"로 옮겨, 기준 문서와 코드 판정표가 어긋나지 않는지 확인한다.
// 실행: node --test src/v2/decide.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Analysis } from "../types.ts";
import { decideB, decideBFinding, decideC, decideD } from "./decide.ts";
import type { BAnswer, CAnswer, DAnswer } from "./types.ts";

const b = (over: Partial<BAnswer>): BAnswer => ({
  section: 1, script_quote: "", source_quote: "", change_type: "기타",
  listener_understands_differently: true, target_judgment_changes: false,
  affects_core_judgment: false, corrected_elsewhere: false, explanation: "", ...over,
});

test("B · s13 U-22 예외 누락: 누가 대상인지 판단이 달라짐 → FAIL", () => {
  assert.equal(decideBFinding(b({ change_type: "적용대상_예외", target_judgment_changes: true })).level, "FAIL");
});
test("B · 사소한 예외 누락: 적용 대상 변경이지만 대상 판단은 그대로 → FAIL 아님, WARNING", () => {
  assert.equal(decideBFinding(b({ change_type: "적용대상_예외", target_judgment_changes: false })).level, "WARNING");
});
test("B · s13 '일부' 누락: 정도 표현 → WARNING", () => {
  assert.equal(decideBFinding(b({ change_type: "정도표현" })).level, "WARNING");
});
test("B · s11 '국내 균주로는' 누락: 민감 광고 주장 범위 확대 → FAIL", () => {
  assert.equal(decideBFinding(b({ change_type: "민감주장_범위확대" })).level, "FAIL");
});
test("B · s06 '충전할 수 있었죠': 시제는 바뀌었지만 전달 의미는 같음 → PASS", () => {
  assert.equal(decideBFinding(b({ change_type: "시제_양태", listener_understands_differently: false })).level, "PASS");
});
test("B · s01 섹션 1 인과 어긋남: 명백한 오류지만 섹션 2가 바로잡음 → WARNING", () => {
  assert.equal(decideBFinding(b({ change_type: "사실_변경", affects_core_judgment: true, corrected_elsewhere: true })).level, "WARNING");
});
test("B · 바로잡히지 않은 사실 변경이 핵심 판단을 바꿈 → FAIL", () => {
  assert.equal(decideBFinding(b({ change_type: "사실_변경", affects_core_judgment: true })).level, "FAIL");
});
test("B · 항목 단계는 발견 중 가장 나쁜 단계, PASS인 발견은 근거 섹션에서 빠짐", () => {
  const r = decideB([
    b({ section: 1, change_type: "정도표현" }),
    b({ section: 3, change_type: "적용대상_예외", target_judgment_changes: true }),
    b({ section: 4, change_type: "시제_양태", listener_understands_differently: false }),
  ]);
  assert.equal(r.level, "FAIL");
  assert.deepEqual(r.sections, [1, 3]);
  assert.equal(r.findings.length, 2);
});
test("B · 발견이 없으면 PASS", () => {
  assert.equal(decideB([]).level, "PASS");
});

const analysis = (roles: Array<"core" | "background">): Analysis => ({
  content_type: "알리기",
  stated_purpose: { quote: "", paragraph: null, summary: "" },
  conclusion: { quote: "", paragraph: null },
  main_units: roles.map((role, i) => ({ id: `U${i + 1}`, name: "", paragraphs: [], core: "", role })),
  non_content: { is_non_content: false, reason: "" },
  missing_in_text: "",
  section_map: [],
});
const c = (over: Partial<CAnswer>): CAnswer => ({
  has_core_message: true, purpose_preserved: true, lost_units: [], unanswered_own_question: false, sections: [], explanation: "", ...over,
});

test("C · s03 여러 맛집 추천 글이 한 곳 방문기로 바뀜 → FAIL", () => {
  assert.equal(decideC(c({ purpose_preserved: false }), analysis(["core", "core"])).level, "FAIL");
});
test("C · 배경(background) 단위만 빠짐 → 세부 생략, PASS", () => {
  const r = decideC(c({ lost_units: ["U2"] }), analysis(["core", "background"]));
  assert.equal(r.level, "PASS");
  assert.deepEqual(r.lost_units, []);
});
test("C · 핵심(core) 단위가 빠짐 → WARNING", () => {
  assert.equal(decideC(c({ lost_units: ["U1"] }), analysis(["core", "background"])).level, "WARNING");
});
test("C · 대본이 꺼낸 질문에 답하지 않음 → WARNING", () => {
  assert.equal(decideC(c({ unanswered_own_question: true }), analysis(["core"])).level, "WARNING");
});
test("C · 얻을 핵심 메시지가 없음 → FAIL", () => {
  assert.equal(decideC(c({ has_core_message: false }), analysis(["core"])).level, "FAIL");
});

const d = (over: Partial<DAnswer>): DAnswer => ({
  first_section_topic: "주제", topic_relation: "same", misleads_topic: false, unexplained_terms: [],
  missing_subject: false, hard_to_follow: false, explanation: "", ...over,
});

test("D · 본 주제로 시작 → PASS", () => {
  assert.equal(decideD(d({})).level, "PASS");
});
test("D · 곁가지(원인 하나)로 시작 → WARNING", () => {
  assert.equal(decideD(d({ topic_relation: "subtopic_or_side" })).level, "WARNING");
});
test("D · 설명 없는 고유명사 → WARNING", () => {
  assert.equal(decideD(d({ unexplained_terms: ["다모앙"] })).level, "WARNING");
});
test("D · 주어가 빠짐 → WARNING", () => {
  assert.equal(decideD(d({ missing_subject: true })).level, "WARNING");
});
test("D · 첫 섹션 때문에 주제를 잘못 이해 → FAIL", () => {
  assert.equal(decideD(d({ misleads_topic: true, topic_relation: "different" })).level, "FAIL");
});
