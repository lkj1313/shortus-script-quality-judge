// 비정상 LLM 응답 처리 테스트 (결정 기록 #33). 외부 API 없이 로컬 가짜 LLM 서버로 확인한다.
// 실행: node --test src/invalid.test.ts

import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { LlmConfig } from "./config.ts";
import { judgeScript } from "./judge.ts";
import { toMarkdown } from "./report.ts";
import type { ScriptFile } from "./types.ts";
import { judgeScriptV2 } from "./v2/judge.ts";
import { judgeScriptV21 } from "./v2_1/judge.ts";

const script: ScriptFile = {
  id: "t01",
  title: "테스트",
  source: "첫 문단입니다. 테스트용 원문입니다.\n\n둘째 문단입니다.",
  sections: [
    { role: "훅", text: "첫 섹션입니다.", sec: 3, sec_measured: false },
    { role: "포인트", text: "둘째 섹션입니다.", sec: 3, sec_measured: false },
  ],
};

const validAnalysis = {
  content_type: "알리기",
  stated_purpose: { quote: "", paragraph: null, summary: "테스트" },
  conclusion: { quote: "", paragraph: null },
  main_units: [{ id: "U1", name: "단위", paragraphs: [1], core: "핵심", role: "core", role_reason: "본론" }],
  non_content: { is_non_content: false, reason: "" },
  missing_in_text: "",
  section_map: [1, 2].map((section) => ({ section, paragraphs: [1], units: ["U1"], claims: [] })),
};
const item = { level: "PASS", sections: [], reason: "문제 없음" };
const validJudgment = {
  A: item,
  B: { ...item, findings: [] },
  C: { ...item, lost_units: [] },
  D: item,
  D2: { level: "PASS", sections: [1], reason: "문제 없음", alternative: "" },
  E: item,
};

/** n번째 호출(1부터)에 무엇을 돌려줄지 정하는 가짜 OpenAI 호환 서버 */
async function withMockLlm(reply: (n: number) => unknown, run: (cfg: LlmConfig, calls: () => number) => Promise<void>) {
  let n = 0;
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      n += 1;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({
        choices: [{ message: { content: JSON.stringify(reply(n)) }, finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  const cfg: LlmConfig = {
    baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: "test", model: "mock", reasoningEffort: "",
    maxCompletionTokens: 100, maxTokensParam: "max_completion_tokens", timeoutMs: 5000,
  };
  try {
    await run(cfg, () => n);
  } finally {
    server.close();
  }
}

for (const [name, judge] of [["v1", judgeScript], ["v2", judgeScriptV2], ["v2.1", judgeScriptV21]] as const) {
  test(`${name} · 1단계 응답이 다시 물어도 비어 있으면 판정 불가, 2단계는 부르지 않음`, async () => {
    await withMockLlm(() => ({}), async (cfg, calls) => {
      const r = await judge(script, { cfg });
      assert.equal(r.mode, "invalid");
      assert.equal(r.verdict, null);
      assert.equal(r.items, null);
      assert.equal(r.invalid?.stage, "analysis");
      assert.ok(r.invalid && r.invalid.errors.length > 0);
      assert.equal(calls(), 2);
      assert.equal(r.usage.calls, 2);
      assert.match(toMarkdown(r), /판정 불가/);
    });
  });

  test(`${name} · 2단계 응답이 다시 물어도 비어 있으면 판정 불가 (기본값으로 판정하지 않음)`, async () => {
    await withMockLlm((n) => (n === 1 ? validAnalysis : {}), async (cfg, calls) => {
      const r = await judge(script, { cfg });
      assert.equal(r.mode, "invalid");
      assert.equal(r.verdict, null);
      assert.equal(r.invalid?.stage, "judgment");
      assert.ok(r.analysis);
      assert.equal(calls(), 3);
    });
  });
}

test("v1 · 첫 응답이 틀려도 다시 물어 고쳐지면 정상 판정", async () => {
  await withMockLlm((n) => (n === 1 ? validAnalysis : n === 2 ? {} : validJudgment), async (cfg, calls) => {
    const r = await judgeScript(script, { cfg });
    assert.equal(r.mode, "full");
    assert.equal(r.verdict, "PASS");
    assert.equal(calls(), 3);
  });
});

test("v1 · 정상 응답은 기존처럼 판정", async () => {
  await withMockLlm((n) => (n === 1 ? validAnalysis : validJudgment), async (cfg) => {
    const r = await judgeScript(script, { cfg });
    assert.equal(r.mode, "full");
    assert.equal(r.verdict, "PASS");
    assert.equal(r.invalid, undefined);
  });
});
