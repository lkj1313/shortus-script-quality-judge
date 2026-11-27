// v2.1 D 판정표 테스트. "이런 답이면 이 단계"가 기준 v3.3 D와 맞는지 확인한다.
// 실행: node --test src/v2_1/decide.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";
import { decideDV21 } from "./decide.ts";
import type { DAnswerV21 } from "./types.ts";

const d = (over: Partial<DAnswerV21>): DAnswerV21 => ({
  core_issue: "핵심 사건", first_section_understanding: "첫 섹션 내용", core_graspable: true,
  other_topic_risk: "none", resolved_later: true, unexplained_terms: [], missing_subject: false,
  hard_to_follow: false, explanation: "", ...over,
});

test("D · 설계용 s13: 첫 섹션이 핵심 문제(시민구단 비위)를 말함, 해결책(연맹 대응)은 뒤에 → PASS", () => {
  assert.equal(decideDV21(d({})).level, "PASS");
});
test("D · 설계용 s11: 문제 제기(유산균이 장까지 못 감)로 시작, 제품은 뒤에 → PASS", () => {
  assert.equal(decideDV21(d({ core_graspable: true, other_topic_risk: "none" })).level, "PASS");
});
test("D · ① 핵심 사건·문제가 S2에서 처음 나옴 → WARNING", () => {
  const r = decideDV21(d({ core_graspable: false }));
  assert.equal(r.level, "WARNING");
  assert.deepEqual(r.sections, [1]);
});
test("D · ② 다른 주제로 들릴 수 있지만 뒤에서 풀림 → WARNING", () => {
  assert.equal(decideDV21(d({ other_topic_risk: "possible", resolved_later: true })).level, "WARNING");
});
test("D · ② 다른 주제로 이해하게 되지만 뒤에서 풀림 → WARNING (v3.3 WARNING은 '뒤 섹션에서 풀린다')", () => {
  assert.equal(decideDV21(d({ other_topic_risk: "misleads", resolved_later: true, core_graspable: false })).level, "WARNING");
});
test("D · ② 다른 주제로 이해하게 되고 뒤에서도 안 풀림 → FAIL", () => {
  assert.equal(decideDV21(d({ other_topic_risk: "misleads", resolved_later: false, core_graspable: false })).level, "FAIL");
});
test("D · ② 가능성만 있고 안 풀림 → FAIL 아님, WARNING", () => {
  assert.equal(decideDV21(d({ other_topic_risk: "possible", resolved_later: false })).level, "WARNING");
});
test("D · ③ 설명 없는 고유명사 → WARNING", () => {
  assert.equal(decideDV21(d({ unexplained_terms: ["어떤사이트"] })).level, "WARNING");
});
test("D · ③ 주어 빠짐 / 한 번에 안 들림 → WARNING", () => {
  assert.equal(decideDV21(d({ missing_subject: true })).level, "WARNING");
  assert.equal(decideDV21(d({ hard_to_follow: true })).level, "WARNING");
});
test("D · 판정 경로에 어떤 질문이 걸렸는지 남는다", () => {
  const r = decideDV21(d({ core_graspable: false, unexplained_terms: ["X"] }));
  assert.ok(r.trace?.some((t) => t.startsWith("①")));
  assert.ok(r.trace?.some((t) => t.startsWith("③")));
});
