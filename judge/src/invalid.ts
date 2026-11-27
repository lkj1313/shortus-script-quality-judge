// 비정상 LLM 응답 처리 (결정 기록 #31, #33). 판정 방식(v1·v2·v2.1)과 별개인 공통 규칙이다.
//
// LLM 응답이 형식 검사에 걸리면 무엇이 틀렸는지 알려 주고 한 번 다시 묻는다(judge.ts의 askValidated).
// 두 번째 응답도 통과하지 못하면, 빠진 값을 기본값(단계 PASS, true/false는 false)으로 채워 판정하지 않고
// "판정 불가"로 돌려준다. 기본값으로 채우면 판정이 PASS 쪽으로도 FAIL 쪽으로도 틀릴 수 있기 때문이다.
// 판정 불가는 렌더링 판정이 아니다. 사람이 검토하거나 다시 판정해야 한다.

import type { Analysis, JudgeResult } from "./types.ts";

export const INVALID_NOTE = "LLM 응답이 다시 물은 뒤에도 형식 검사를 통과하지 못해 판정하지 않았다. 자동으로 렌더링하지 말고 사람이 검토하거나 다시 판정한다.";

type Base = Pick<JudgeResult, "id" | "judgeVersion" | "criteriaVersion" | "signals" | "usage" | "createdAt">;

export function invalidResult(
  base: Base,
  model: string,
  stage: "analysis" | "judgment",
  errors: string[],
  analysis: Analysis | null,
): JudgeResult & { warnings: string[] } {
  const prefix = stage === "analysis" ? "분석" : "판정";
  return {
    ...base,
    mode: "invalid",
    model,
    verdict: null,
    items: null,
    advisory: null,
    analysis,
    invalid: { stage, errors },
    warnings: errors.map((e) => `${prefix}: ${e}`),
  };
}
