// 평가 스크립트(run-eval.ts, compare.ts)가 같이 쓰는 것: 정답 불러오기, 판정 결과에서 칸 꺼내기.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { JudgeResult } from "../src/types.ts";

export type GoldItem = { level: string; sections: number[]; note?: string };
export type Gold = Record<string, Record<string, GoldItem>>;
/** 채점하는 칸. D2는 권고라 전체 판정에는 안 들어가지만 일치는 따로 본다 */
export const KEYS = ["A", "B", "C", "D", "E", "D2", "overall"] as const;
export type Key = (typeof KEYS)[number];
export const ITEM_COLS = ["A", "B", "C", "D", "E", "D2"] as const;

export const ROOT = join(import.meta.dirname, "..", "..");
export const GOLD_FILES: Record<string, string> = {
  dev: join(ROOT, "라벨링", "정답_설계용_5개_v3.3.json"),
  val: join(ROOT, "라벨링", "광조_라벨_검증용_v3.3.json"),
  hold: join(ROOT, "라벨링", "광조_라벨_추가검증_v3.3.json"),
};

/** 정답 파일이 아직 없을 때 쓸 대본 순서 (라벨링 때 쓴 세트별 순서와 같게) */
export const SET_ORDERS: Record<string, string[]> = {
  hold: ["s12", "s07", "s04", "s08"],
};

/** 세트마다 다르게 읽어야 하는 이유 */
export const SET_NOTES: Record<string, string> = {
  dev: "설계용 세트는 기준을 만들 때 썼고 기준점 사례가 프롬프트에 들어 있다. 디버깅용이며 성능 지표로 쓰지 않는다.",
  val: "기준 확정 뒤 라벨링했고, 대본·정답은 판정기 프롬프트에 들어가지 않는다. 다만 v1의 '원문이 밝힌 목적 먼저 뽑기'는 이 세트 s05에서 Claude 평가자가 놓친 것을 보고 넣었다(#22). v2·v2.1은 v1의 이 세트 결과를 본 뒤 설계했으므로 v2·v2.1의 val 수치는 사후 확인이다.",
  hold: "v1·v2·v2.1 판정기(프롬프트·기준점 사례·판정표)를 만들 때 쓰지 않은 세트라 세 판정기를 공정하게 비교한다. 단, 기준 문서(v3.3)는 14개 전체 분석에서 나왔다.",
};

/** 정답이 없으면 대본 순서만 돌려준다. 판정은 먼저 돌리고 채점은 라벨링 뒤 compare.ts로 할 때 쓴다 */
export async function loadGoldOrEmpty(setName: string): Promise<{ order: string[]; gold: Gold; hasGold: boolean }> {
  try {
    return { ...(await loadGold(setName)), hasGold: true };
  } catch (e) {
    const order = SET_ORDERS[setName];
    if (!order) throw e;
    return { order, gold: Object.fromEntries(order.map((id) => [id, {}])), hasGold: false };
  }
}

export async function loadGold(setName: string): Promise<{ order: string[]; gold: Gold }> {
  const file = GOLD_FILES[setName];
  if (!file) throw new Error(`세트는 ${Object.keys(GOLD_FILES).join(", ")} 중 하나입니다 (받은 값: ${setName})`);
  let text: string;
  try {
    text = await readFile(file, "utf-8");
  } catch {
    throw new Error(`${setName} 세트의 사람 정답 파일이 없습니다: ${file}`);
  }
  const raw = JSON.parse(text) as { order?: string[]; items: Gold };
  const order = raw.order ?? Object.keys(raw.items);
  return { order: order.filter((id) => raw.items[id]), gold: raw.items };
}

export function judgedLevel(r: JudgeResult, k: Key): string | null {
  if (!r.items) return null;
  if (k === "overall") return r.verdict;
  if (k === "D2") return r.advisory?.D2.level ?? null;
  return r.items[k].level;
}
export function judgedSections(r: JudgeResult, k: Key): number[] {
  if (!r.items || k === "overall") return [];
  if (k === "D2") return r.advisory?.D2.sections ?? [];
  return r.items[k].sections;
}
export function judgedReason(r: JudgeResult, k: Key): string {
  if (!r.items || k === "overall") return "";
  if (k === "D2") return r.advisory?.D2.reason ?? "";
  return r.items[k].reason;
}
/**
 * 저장된 결과에서 형식 검사 오류가 남은 실행을 찾는다. #33 수정 전에 돌린 결과는 이런 실행도 기본값으로
 * 판정돼 있으므로, 수정 뒤 판정기와 같은 기준으로 보려면 판정 불가로 친다. 인용 불일치(S#…)는 해당하지 않는다.
 */
export function leftoverErrors(r: JudgeResult): string[] {
  const warnings = (r as JudgeResult & { warnings?: string[] }).warnings ?? [];
  return warnings.filter((w) => /^(분석|판정|질문 답): /.test(w));
}
export const isUnjudged = (r: JudgeResult, asFixed: boolean) => r.mode === "invalid" || (asFixed && leftoverErrors(r).length > 0);

export const jaccard = (a: number[], b: number[]) => {
  const A = new Set(a);
  const B = new Set(b);
  const inter = [...A].filter((x) => B.has(x)).length;
  const uni = new Set([...A, ...B]).size;
  return uni === 0 ? 1 : inter / uni;
};
