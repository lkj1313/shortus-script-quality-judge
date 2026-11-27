// LLM 설정은 환경 변수로 받는다. judge/.env 파일이 있으면 먼저 읽는다(.env는 .gitignore에 들어 있다).
// 터미널에서 export한 값이 있으면 그 값이 .env보다 우선한다(Node process.loadEnvFile 동작).
// 기본값은 Kimi Open Platform(OpenAI 호환 API). 다른 OpenAI 호환 제공자는 LLM_BASE_URL, LLM_MODEL만 바꾸면 된다.

import { existsSync } from "node:fs";
import { join } from "node:path";

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Kimi K3 계열의 reasoning_effort ("low" | "high" | "max"). 빈 문자열이면 보내지 않는다. */
  reasoningEffort: string;
  maxCompletionTokens: number;
  /** 출력 길이 파라미터 이름. Kimi는 max_completion_tokens (max_tokens는 deprecated) */
  maxTokensParam: string;
  timeoutMs: number;
}

export const ENV_FILE = join(import.meta.dirname, "..", ".env");

function loadDotEnv(): void {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
}

export function loadLlmConfig(): LlmConfig | null {
  loadDotEnv();
  const apiKey = (process.env.LLM_API_KEY ?? process.env.MOONSHOT_API_KEY ?? "").trim();
  if (!apiKey) return null;
  // API 키는 ASCII 문자열이다. 한글 등이 섞였으면 README 예시 문구를 그대로 넣은 경우가 대부분이다.
  if (/[^\x21-\x7E]/.test(apiKey)) {
    throw new Error(
      "LLM_API_KEY에 키가 아닌 글자(한글·공백 등)가 들어 있습니다. 예시 문구를 그대로 넣었는지 확인하세요. " +
        "터미널에서 export한 값은 .env보다 우선하므로, .env를 쓰려면 그 터미널에서 `unset LLM_API_KEY`를 먼저 실행하세요.",
    );
  }
  return {
    baseUrl: (process.env.LLM_BASE_URL || "https://api.moonshot.ai/v1").replace(/\/+$/, ""),
    apiKey,
    model: process.env.LLM_MODEL || "kimi-k3.1-pro",
    reasoningEffort: process.env.LLM_REASONING_EFFORT ?? "high",
    maxCompletionTokens: Number(process.env.LLM_MAX_COMPLETION_TOKENS || 32000),
    maxTokensParam: process.env.LLM_MAX_TOKENS_PARAM || "max_completion_tokens",
    timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 300000),
  };
}

/** 로그나 결과 파일에 키가 남지 않도록 설정을 요약할 때만 쓴다. */
export function describeConfig(cfg: LlmConfig): string {
  return `${cfg.model} @ ${cfg.baseUrl} (reasoning_effort=${cfg.reasoningEffort || "미지정"})`;
}
