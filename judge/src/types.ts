// 판정기 전체에서 쓰는 타입. Node의 타입 제거 실행을 쓰므로 enum 같은 변환 문법은 쓰지 않는다.

export const LEVELS = ["PASS", "WARNING", "FAIL"] as const;
export type Level = (typeof LEVELS)[number];
export type AdvisoryLevel = "PASS" | "WARNING";
export const ITEM_KEYS = ["A", "B", "C", "D", "E"] as const;
export type ItemKey = (typeof ITEM_KEYS)[number];
/**
 * v1: LLM이 단계까지 결정
 * v2: LLM은 질문에 답하고 단계는 코드 판정표가 결정 (B·C·D)
 * v2.1: v2에서 D 질문만 바꿈 (첫 섹션만 듣고 원문의 핵심 사건·문제를 파악할 수 있는가)
 */
export type JudgeVersion = "v1" | "v2" | "v2.1";
export const JUDGE_VERSIONS: readonly JudgeVersion[] = ["v1", "v2", "v2.1"];

export interface Section {
  role: string;
  text: string;
  sec: number | null;
  sec_measured: boolean | null;
}

/** data/scripts/sXX.json 형식 (쇼더스에서 수집한 원문 + 대본) */
export interface ScriptFile {
  id: string;
  type?: string;
  trait?: string;
  title: string;
  url?: string;
  source: string;
  sections: Section[];
  total_sec?: number;
}

export interface ItemJudgment {
  level: Level;
  sections: number[];
  reason: string;
  /** v2: 어떤 질문 답이 어떤 규칙을 거쳐 이 단계가 됐는지 */
  trace?: string[];
}

export interface BFinding {
  section: number;
  level: "WARNING" | "FAIL";
  script_quote: string;
  source_quote: string;
  issue: string;
}

export interface Judgment {
  A: ItemJudgment;
  B: ItemJudgment & { findings: BFinding[] };
  C: ItemJudgment & { lost_units: string[] };
  D: ItemJudgment;
  D2: { level: AdvisoryLevel; sections: number[]; reason: string; alternative: string };
  E: ItemJudgment;
}

export interface MainUnit {
  id: string;
  name: string;
  paragraphs: number[];
  core: string;
  /** v2만: 원문 목적에 직접 답하는 본론(core)인가, 덧붙인 배경(background)인가 */
  role?: "core" | "background";
  role_reason?: string;
}

export interface SectionMap {
  section: number;
  paragraphs: number[];
  units: string[];
  claims: string[];
}

/** 1단계(구조 분석) 결과 */
export interface Analysis {
  content_type: string;
  stated_purpose: { quote: string; paragraph: number | null; summary: string };
  conclusion: { quote: string; paragraph: number | null };
  main_units: MainUnit[];
  non_content: { is_non_content: boolean; reason: string };
  missing_in_text: string;
  section_map: SectionMap[];
}

export interface OrderInversion {
  earlierSection: number;
  laterSection: number;
  detail: string;
}

/** 0단계(규칙 검사) 결과. 판정이 아니라 2단계에 넘기는 신호다. */
export interface RuleSignals {
  sourceChars: number;
  thinSource: boolean;
  nonContentHits: string[];
  numbersNotInSource: string[];
  orderInversions: OrderInversion[];
}

export interface Usage {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  ms: number;
}

export interface JudgeResult {
  id: string;
  judgeVersion: JudgeVersion;
  criteriaVersion: string;
  /** full: 판정함 / rules-only: LLM 없이 규칙 검사만 / invalid: LLM 응답이 끝내 형식 검사를 통과하지 못해 판정 불가 */
  mode: "full" | "rules-only" | "invalid";
  model: string | null;
  /** 전체 판정 (D2 제외 A~E 중 가장 나쁜 단계). rules-only·invalid면 null */
  verdict: Level | null;
  items: Omit<Judgment, "D2"> | null;
  /** 렌더링을 막지 않는 권고 */
  advisory: { D2: Judgment["D2"] } | null;
  analysis: Analysis | null;
  /** v2: LLM의 질문 답 원본. 판정표가 바뀌면 LLM을 다시 부르지 않고 재적용한다 */
  answers?: unknown;
  /** v2: LLM이 인용한 문장이 실제 원문·대본에 있는지 코드로 확인한 결과 */
  quoteChecks?: { total: number; verified: number; failed: string[] };
  /** invalid일 때: 어느 단계에서 어떤 형식 오류가 남았나 */
  invalid?: { stage: "analysis" | "judgment"; errors: string[] };
  signals: RuleSignals;
  usage: Usage;
  createdAt: string;
}
