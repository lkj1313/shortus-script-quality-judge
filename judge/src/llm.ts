// OpenAI 호환 Chat Completions API를 fetch로 부른다. 외부 패키지가 없다.
// 기본 대상은 Kimi Open Platform(https://api.moonshot.ai/v1). JSON Mode(response_format json_object)를 쓴다.
// API 키는 Authorization 헤더로만 보내고, 로그·결과 파일에는 남기지 않는다.

import type { LlmConfig } from "./config.ts";

export interface ChatResult {
  json: unknown;
  usage: { promptTokens: number; completionTokens: number; reasoningTokens: number };
  ms: number;
}

export class LlmError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.retryable = retryable;
  }
}

interface ChatResponse {
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
  error?: { type?: string; message?: string };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callOnce(cfg: LlmConfig, system: string, user: string): Promise<ChatResult> {
  const body: Record<string, unknown> = {
    model: cfg.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    response_format: { type: "json_object" },
    [cfg.maxTokensParam]: cfg.maxCompletionTokens,
  };
  if (cfg.reasoningEffort) body.reasoning_effort = cfg.reasoningEffort;

  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
  } catch (e) {
    throw new LlmError(`요청 실패: ${(e as Error).message}`, true);
  }
  const ms = Date.now() - started;
  const data = (await res.json().catch(() => ({}))) as ChatResponse;

  if (!res.ok) {
    const msg = data.error?.message ?? res.statusText;
    // 429(한도), 5xx만 다시 시도한다. 400·401은 설정 문제라 바로 멈춘다.
    throw new LlmError(`HTTP ${res.status}: ${msg}`, res.status === 429 || res.status >= 500);
  }
  const choice = data.choices?.[0];
  if (choice?.finish_reason === "length") {
    throw new LlmError("응답이 길이 제한에서 잘렸다. LLM_MAX_COMPLETION_TOKENS를 늘려야 한다.", false);
  }
  const content = choice?.message?.content ?? "";
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    throw new LlmError(`JSON 파싱 실패: ${content.slice(0, 200)}`, true);
  }
  return {
    json,
    ms,
    usage: {
      promptTokens: data.usage?.prompt_tokens ?? 0,
      completionTokens: data.usage?.completion_tokens ?? 0,
      reasoningTokens: data.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
    },
  };
}

/** 한도 초과·서버 오류·JSON 파싱 실패는 최대 3번까지 간격을 늘려 다시 시도한다. */
export async function chatJSON(cfg: LlmConfig, system: string, user: string): Promise<ChatResult> {
  let lastErr: LlmError | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await callOnce(cfg, system, user);
    } catch (e) {
      lastErr = e instanceof LlmError ? e : new LlmError(String(e), false);
      if (!lastErr.retryable) break;
      await sleep(2000 * 2 ** attempt);
    }
  }
  throw lastErr ?? new LlmError("알 수 없는 오류", false);
}
