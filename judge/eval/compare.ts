// 여러 평가 결과 폴더(run-eval.ts 출력)를 모아 판정기·모델별로 비교한다. LLM은 부르지 않는다.
//   node eval/compare.ts results/eval/val_v1_k3.1-pro_<시각> results/eval/val_v2_k3.1-pro_<시각> ...
//   --as-fixed  #33 수정 전에 저장된 결과 중 형식 오류가 남은 실행을 판정 불가로 본다
//               (수정 뒤 판정기와 같은 처리). 이 옵션이 없어도 mode가 invalid인 실행은 늘 판정 불가로 센다
//   판정 불가 처리 (run-eval.ts와 같은 규칙): 채점·일관성·모델 간 편차에서는 빼고, 시간·토큰에는 넣는다(실제로 쓴 비용).
//               정확도는 두 가지로 낸다. 판정된 실행 = 판정 불가를 분모에서 뺀 값, 전체 실행 = 판정 불가를 오답으로 친 값
//   --reapply   v2·v2.1 결과는 저장된 질문 답에 지금 판정표(src/v2/decide.ts, src/v2_1/decide.ts)를 다시 적용해 채점한다
//
// 보는 것
//   1. 정확도   사람 정답과 같은 칸 비율. 실행마다 채점한 값(호출 1번의 기대 정확도)과 여러 번 돌린 다수결 값
//   2. 일관성   같은 모델로 여러 번 돌렸을 때 모든 실행이 같은 판정을 낸 칸 비율
//   3. 모델 간 편차   같은 판정기·같은 세트에서 두 모델의 판정을 하나씩 뽑았을 때 같을 비율.
//                    같은 모델의 실행 두 개가 같을 비율(모델 안 흔들림)과 나란히 놓아,
//                    모델이 바뀌어서 생기는 차이만 본다 (질문을 쪼개면 이 차이가 줄어드는가)
//   4. 응답 시간·토큰   대본 1회 판정 평균
// 결과: results/compare/compare_<시각>.md, .json

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { overallVerdict } from "../src/aggregate.ts";
import { JUDGE_VERSIONS } from "../src/types.ts";
import type { Judgment, JudgeResult, JudgeVersion } from "../src/types.ts";
import { applyDecisionTable } from "../src/v2/judge.ts";
import type { V2Answers } from "../src/v2/types.ts";
import { applyDecisionTableV21 } from "../src/v2_1/decide.ts";
import type { V21Answers } from "../src/v2_1/types.ts";
import { ITEM_COLS, KEYS, SET_NOTES, isUnjudged, jaccard, judgedLevel, judgedSections, loadGoldOrEmpty } from "./common.ts";
import type { Gold, Key } from "./common.ts";

type Ratio = [number, number];

interface Condition {
  dir: string;
  label: string;
  set: string;
  judge: JudgeVersion;
  model: string;
  plannedRuns: number;
  order: string[];
  /** 대본 id → 성공한 실행 결과 (실행 번호 순) */
  results: Record<string, JudgeResult[]>;
  /** --reapply로 판정이 바뀐 칸 수 */
  reapplied: number;
  /** 판정 불가로 뺀 실행 수 */
  unjudged: number;
  /** 대본 id → 판정 불가 실행 수 (전체 실행 기준 정확도의 분모에 넣는다) */
  unjudgedById: Record<string, number>;
  /** 판정 불가 실행 (채점에서는 빼고 시간·토큰에는 넣는다) */
  unjudgedResults: JudgeResult[];
}

const args = process.argv.slice(2);
const reapply = args.includes("--reapply");
const asFixed = args.includes("--as-fixed");
const dirs = args.filter((a) => !a.startsWith("--"));
if (dirs.length === 0) {
  console.error("비교할 결과 폴더를 주세요. 예: node eval/compare.ts results/eval/val_v1_k3.1-pro_* results/eval/val_v2_k3.1-pro_*");
  process.exit(1);
}

async function loadCondition(dir: string): Promise<Condition> {
  const summary = JSON.parse(await readFile(join(dir, "summary.json"), "utf-8")) as {
    set: string;
    judge?: JudgeVersion;
    runs: number;
    model: string | null;
    order: string[];
  };
  // judge 필드가 없는 폴더는 v2를 만들기 전에 돌린 v1 결과다
  const judge = summary.judge ?? "v1";
  const results: Record<string, JudgeResult[]> = Object.fromEntries(summary.order.map((id) => [id, []]));
  let unjudged = 0;
  const unjudgedById: Record<string, number> = {};
  const unjudgedResults: JudgeResult[] = [];
  for (const f of await readdir(dir)) {
    const m = f.match(/^(s\d+)_run(\d+)\.json$/);
    if (!m) continue;
    const r = JSON.parse(await readFile(join(dir, f), "utf-8")) as JudgeResult;
    if (isUnjudged(r, asFixed)) {
      unjudged += 1;
      unjudgedById[m[1]] = (unjudgedById[m[1]] ?? 0) + 1;
      unjudgedResults.push(r);
      continue;
    }
    if (!r.items) continue;
    (results[m[1]] ??= [])[Number(m[2]) - 1] = r;
  }
  let reapplied = 0;
  for (const id of Object.keys(results)) {
    results[id] = results[id].filter(Boolean);
    if (!reapply || judge === "v1") continue;
    results[id] = results[id].map((r) => {
      if (!r.answers || !r.analysis) return r;
      const j: Judgment =
        judge === "v2.1" ? applyDecisionTableV21(r.answers as V21Answers, r.analysis) : applyDecisionTable(r.answers as V2Answers, r.analysis);
      const { D2, ...items } = j;
      const nr: JudgeResult = { ...r, items, advisory: { D2 }, verdict: overallVerdict(j) };
      reapplied += KEYS.filter((k) => judgedLevel(r, k) !== judgedLevel(nr, k)).length;
      return nr;
    });
  }
  const model = summary.model ?? "규칙만";
  return {
    dir, label: `${judge}·${model}`, set: summary.set, judge, model, plannedRuns: summary.runs, order: summary.order,
    results, reapplied, unjudged, unjudgedById, unjudgedResults,
  };
}

/** 가장 많이 나온 판정. 동률이면 앞선 실행의 판정 */
function majority(levels: string[]): string | null {
  if (levels.length === 0) return null;
  const count = new Map<string, number>();
  for (const l of levels) count.set(l, (count.get(l) ?? 0) + 1);
  let best = levels[0];
  for (const [l, n] of count) if (n > (count.get(best) ?? 0)) best = l;
  return best;
}
const levelsOf = (rs: JudgeResult[], k: Key) => rs.map((r) => judgedLevel(r, k)).filter((x): x is string => x !== null);
const add = (a: Ratio, b: Ratio): Ratio => [a[0] + b[0], a[1] + b[1]];
const pct = ([n, d]: Ratio) => (d ? `${n}/${d} (${Math.round((100 * n) / d)}%)` : "-");
const rate = ([n, d]: Ratio) => (d ? n / d : null);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

interface Metrics {
  label: string;
  set: string;
  judge: JudgeVersion;
  model: string;
  done: number;
  planned: number;
  perRun: Record<Key, Ratio>;
  majority: Record<Key, Ratio>;
  items: Ratio;
  /** 판정 불가를 오답으로 친 항목 일치 (분모 = 전체 실행) */
  itemsAllRuns: Ratio;
  /** 판정 불가를 오답으로 친 전체 판정 일치 (분모 = 전체 실행) */
  overallAllRuns: Ratio;
  itemsMajority: Ratio;
  overlap: number | null;
  stability: Ratio | null;
  /** 같은 대본·같은 칸에서 실행 두 개를 뽑았을 때 같은 비율 */
  pairwise: Ratio | null;
  sec: number | null;
  secMax: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  calls: number | null;
  quotes: Ratio | null;
  reapplied: number;
  unjudged: number;
}

function measure(c: Condition, gold: Gold): Metrics {
  const perRun = Object.fromEntries(KEYS.map((k) => [k, [0, 0]])) as Record<Key, Ratio>;
  const maj = Object.fromEntries(KEYS.map((k) => [k, [0, 0]])) as Record<Key, Ratio>;
  const overlaps: number[] = [];
  let stab: Ratio = [0, 0];
  const all: JudgeResult[] = [];
  for (const id of c.order) {
    const rs = c.results[id] ?? [];
    all.push(...rs);
    for (const k of KEYS) {
      const g = gold[id]?.[k]?.level;
      const ls = levelsOf(rs, k);
      if (g) {
        for (const l of ls) perRun[k] = add(perRun[k], [l === g ? 1 : 0, 1]);
        const m = majority(ls);
        if (m) maj[k] = add(maj[k], [m === g ? 1 : 0, 1]);
      }
      if (ls.length >= 2) stab = add(stab, [new Set(ls).size === 1 ? 1 : 0, 1]);
    }
    for (const k of ITEM_COLS) {
      const g = gold[id]?.[k];
      if (!g || g.level === "PASS" || g.sections.length === 0) continue;
      for (const r of rs) overlaps.push(jaccard(g.sections, judgedSections(r, k)));
    }
  }
  // 전체 실행 기준: 판정 불가 실행을 정답이 있는 칸마다 오답으로 더한다
  const perRunAll = Object.fromEntries(KEYS.map((k) => [k, [...perRun[k]] as Ratio])) as Record<Key, Ratio>;
  for (const id of c.order) {
    const n = c.unjudgedById[id] ?? 0;
    if (!n) continue;
    for (const k of KEYS) if (gold[id]?.[k]?.level) perRunAll[k] = add(perRunAll[k], [0, n]);
  }
  const sumKeys = (src: Record<Key, Ratio>) => ITEM_COLS.reduce<Ratio>((s, k) => add(s, src[k]), [0, 0]);
  // 시간·토큰은 판정 불가 실행도 넣는다 (실제로 쓴 비용)
  const costRuns = [...all, ...c.unjudgedResults];
  const avg = (f: (r: JudgeResult) => number) => mean(costRuns.map(f));
  const quoted = all.filter((r) => r.quoteChecks);
  return {
    label: c.label,
    set: c.set,
    judge: c.judge,
    model: c.model,
    done: all.length,
    planned: c.order.length * c.plannedRuns,
    perRun,
    majority: maj,
    items: sumKeys(perRun),
    itemsAllRuns: sumKeys(perRunAll),
    overallAllRuns: perRunAll.overall,
    itemsMajority: sumKeys(maj),
    overlap: mean(overlaps),
    stability: stab[1] ? stab : null,
    pairwise: (() => {
      const r = pairAgreement(c, null);
      return r[1] ? r : null;
    })(),
    sec: avg((r) => r.usage.ms / 1000),
    secMax: costRuns.length ? Math.max(...costRuns.map((r) => r.usage.ms / 1000)) : null,
    promptTokens: avg((r) => r.usage.promptTokens),
    completionTokens: avg((r) => r.usage.completionTokens),
    reasoningTokens: avg((r) => r.usage.reasoningTokens),
    calls: avg((r) => r.usage.calls),
    quotes: quoted.length
      ? quoted.reduce<Ratio>((s, r) => add(s, [r.quoteChecks!.verified, r.quoteChecks!.total]), [0, 0])
      : null,
    reapplied: c.reapplied,
    unjudged: c.unjudged,
  };
}

const BCD: readonly Key[] = ["B", "C", "D"];

/**
 * 같은 대본·같은 칸에서 판정을 두 개 뽑았을 때 같은 비율.
 * b가 있으면 a의 실행 하나와 b의 실행 하나(모델 간), b가 null이면 a 안의 서로 다른 실행 두 개(모델 안).
 */
function pairAgreement(a: Condition, b: Condition | null, keys: readonly Key[] = KEYS): Ratio {
  let r: Ratio = [0, 0];
  const other = b ?? a;
  for (const id of a.order.filter((x) => other.order.includes(x))) {
    for (const k of keys) {
      const la = levelsOf(a.results[id] ?? [], k);
      if (b === null) {
        for (let i = 0; i < la.length; i++) for (let j = i + 1; j < la.length; j++) r = add(r, [la[i] === la[j] ? 1 : 0, 1]);
      } else {
        for (const x of la) for (const y of levelsOf(b.results[id] ?? [], k)) r = add(r, [x === y ? 1 : 0, 1]);
      }
    }
  }
  return r;
}

const round = (x: number | null, d = 0) => (x === null ? "-" : x.toFixed(d));
const pp = (a: number | null, b: number | null) => (a === null || b === null ? "-" : `${b - a >= 0 ? "+" : ""}${Math.round((b - a) * 100)}%p`);
const diff = (a: number | null, b: number | null, d = 0) => (a === null || b === null ? "-" : `${b - a >= 0 ? "+" : ""}${(b - a).toFixed(d)}`);

// ── 불러오기 ───────────────────────────────────────────────────────
const conditions = await Promise.all(dirs.map(loadCondition));
const labelCount = new Map<string, number>();
for (const c of conditions) {
  const key = `${c.set}|${c.label}`;
  const n = (labelCount.get(key) ?? 0) + 1;
  labelCount.set(key, n);
  if (n > 1) c.label = `${c.label}#${n}`;
}
const sets = [...new Set(conditions.map((c) => c.set))];
const golds: Record<string, Gold> = {};
const noGold = new Set<string>();
for (const s of sets) {
  const g = await loadGoldOrEmpty(s);
  golds[s] = g.gold;
  if (!g.hasGold) noGold.add(s);
}

const L: string[] = [`# 판정기 비교 (${new Date().toISOString().slice(0, 16)})`, ""];
L.push("- 정답: 광조(사람) 라벨. 실행별 = 모든 실행을 각각 채점한 값(판정 1번의 기대 정확도), 다수결 = 실행들의 다수결 판정을 채점한 값.");
L.push("- 일관성 = 같은 모델로 2번 이상 돌린 대본에서 모든 실행이 같은 판정을 낸 칸 비율 (A~E, D2, 전체 판정).");
L.push("- 판정 불가 실행은 채점·일관성·모델 간 편차에서 빼고, 시간·토큰에는 넣는다(실제로 쓴 비용). 정확도는 두 가지로 낸다: 판정된 실행 = 판정 불가를 분모에서 뺀 값, 전체 실행 = 판정 불가를 오답으로 친 값. 판정 불가가 없는 조건은 두 값이 같다. 다수결·항목별 표·v1 대비 변화는 판정된 실행 기준이다.");
if (asFixed) L.push("- --as-fixed: 형식 오류가 남은 채 기본값으로 판정된 실행(#33 수정 전 결과)을 판정 불가로 본다. 이 실행은 수정 전 판정기로 돌린 것이라, 시간·토큰에는 고친 판정기라면 부르지 않았을 2단계 호출이 들어 있을 수 있다.");
if (reapply) L.push("- --reapply: v2 결과는 저장된 질문 답에 지금 판정표를 다시 적용해 채점했다 (LLM 호출 없음).");
L.push("", "| 조건 | 결과 폴더 |", "|---|---|", ...conditions.map((c) => `| ${c.set} · ${c.label} | ${basename(c.dir)} |`));

const json: Record<string, unknown> = { createdAt: new Date().toISOString(), reapply, asFixed, sets: {} };

for (const set of sets) {
  const cs = conditions.filter((c) => c.set === set);
  const ms = cs.map((c) => measure(c, golds[set]));
  const setJson: Record<string, unknown> = { conditions: ms };
  (json.sets as Record<string, unknown>)[set] = setJson;

  L.push("", `## ${set} 세트`, "");
  if (SET_NOTES[set]) L.push(`- ${SET_NOTES[set]}`);
  if (noGold.has(set)) L.push("- 사람 정답이 아직 없어 정확도 칸은 비어 있다. 일관성·모델 간 편차·시간·토큰만 본다.");
  L.push(`- 대본: ${[...new Set(cs.flatMap((c) => c.order))].join(", ")}`, "");

  // 1. 정확도·일관성
  L.push("### 1. 정확도·일관성", "");
  L.push("| 조건 | 판정 수 | 판정 불가 | 항목 일치 (판정된 실행) | 항목 일치 (전체 실행) | 항목 일치 (다수결) | 전체 판정 (판정된 실행) | 전체 판정 (전체 실행) | 전체 판정 (다수결) | 근거 겹침 | 일관성 (모든 실행 같음) | 실행 쌍 일치 |");
  L.push("|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const m of ms) {
    L.push(
      `| ${m.label} | ${m.done}/${m.planned} | ${m.unjudged} | ${pct(m.items)} | ${pct(m.itemsAllRuns)} | ${pct(m.itemsMajority)} | ${pct(m.perRun.overall)} | ${pct(m.overallAllRuns)} | ${pct(m.majority.overall)} | ${round(m.overlap, 2)} | ${m.stability ? pct(m.stability) : "1회 실행"} | ${m.pairwise ? pct(m.pairwise) : "-"} |`,
    );
  }

  // 항목별 정확도: B·C·D가 실제로 나아졌는지
  L.push("", "**항목별 일치 (실행별, 판정된 실행 기준)**", "", `| 항목 | ${ms.map((m) => m.label).join(" | ")} |`, `|---|${ms.map(() => "---").join("|")}|`);
  for (const k of KEYS) L.push(`| ${k === "overall" ? "전체" : k} | ${ms.map((m) => pct(m.perRun[k])).join(" | ")} |`);

  // 2. 응답 시간·토큰
  L.push("", "### 2. 응답 시간·토큰 (대본 1회 판정 평균, 판정 불가 실행 포함)", "");
  L.push("| 조건 | 시간(초) | 가장 오래(초) | 입력 토큰 | 출력 토큰 | 그중 사고 | LLM 호출 | 인용 검증 |", "|---|---|---|---|---|---|---|---|");
  for (const m of ms) {
    L.push(
      `| ${m.label} | ${round(m.sec, 1)} | ${round(m.secMax, 0)} | ${round(m.promptTokens)} | ${round(m.completionTokens)} | ${round(m.reasoningTokens)} | ${round(m.calls, 1)} | ${m.quotes ? pct(m.quotes) : "-"} |`,
    );
  }
  if (reapply) for (const m of ms.filter((x) => x.judge !== "v1")) L.push(`- ${m.label}: 지금 판정표로 다시 계산해 바뀐 칸 ${m.reapplied}개`);

  // 3. 같은 모델에서 v1 → v2, v1 → v2.1
  const models = [...new Set(cs.map((c) => c.model))];
  const pairs = models.flatMap((model) =>
    JUDGE_VERSIONS.filter((j) => j !== "v1").map((later) => ({
      model,
      later,
      v1: ms.filter((m) => m.model === model && m.judge === "v1"),
      v2: ms.filter((m) => m.model === model && m.judge === later),
    })),
  ).filter((p) => p.v1.length === 1 && p.v2.length === 1);
  if (pairs.length) {
    L.push("", "### 3. 같은 모델·같은 데이터에서 v1 대비 변화", "");
    L.push("| 모델 | 비교 | 항목 일치 | 전체 판정 | B | C | D | 일관성 | 시간 | 입력 토큰 | 출력 토큰 |", "|---|---|---|---|---|---|---|---|---|---|---|");
    for (const { model, later, v1: [a], v2: [b] } of pairs) {
      L.push(
        `| ${model} | v1 → ${later} | ${pp(rate(a.items), rate(b.items))} | ${pp(rate(a.perRun.overall), rate(b.perRun.overall))} | ${pp(rate(a.perRun.B), rate(b.perRun.B))} | ${pp(rate(a.perRun.C), rate(b.perRun.C))} | ${pp(rate(a.perRun.D), rate(b.perRun.D))} | ${a.stability && b.stability ? pp(rate(a.stability), rate(b.stability)) : "-"} | ${diff(a.sec, b.sec, 1)}초 | ${diff(a.promptTokens, b.promptTokens)} | ${diff(a.completionTokens, b.completionTokens)} |`,
      );
    }
  }

  // 4. 모델 간 편차: 같은 판정기에서 모델이 바뀌면 판정이 얼마나 달라지는가
  const cross: Record<string, { all: Ratio; bcd: Ratio; within: Ratio; withinBcd: Ratio }> = {};
  const crossLines: string[] = [];
  for (const judge of JUDGE_VERSIONS) {
    const byJudge = cs.filter((c) => c.judge === judge);
    const acc = { all: [0, 0] as Ratio, bcd: [0, 0] as Ratio, within: [0, 0] as Ratio, withinBcd: [0, 0] as Ratio };
    let hasPair = false;
    for (let i = 0; i < byJudge.length; i++) {
      acc.within = add(acc.within, pairAgreement(byJudge[i], null));
      acc.withinBcd = add(acc.withinBcd, pairAgreement(byJudge[i], null, BCD));
      for (let j = i + 1; j < byJudge.length; j++) {
        if (byJudge[i].model === byJudge[j].model) continue;
        hasPair = true;
        const r = pairAgreement(byJudge[i], byJudge[j]);
        const rb = pairAgreement(byJudge[i], byJudge[j], BCD);
        acc.all = add(acc.all, r);
        acc.bcd = add(acc.bcd, rb);
        crossLines.push(`| ${judge} | ${byJudge[i].model} ↔ ${byJudge[j].model} | ${pct(r)} | ${pct(rb)} |`);
      }
    }
    if (hasPair) cross[judge] = acc;
  }
  if (crossLines.length) {
    L.push("", "### 4. 모델 간 편차 (같은 판정기에서 두 모델의 판정을 하나씩 뽑았을 때 같은 비율)", "");
    L.push("| 판정기 | 모델 쌍 | 전체 칸 | B·C·D 칸 |", "|---|---|---|---|", ...crossLines);
    L.push("", "| 판정기 | 모델 간 (전체) | 모델 안 실행끼리 (전체) | 모델 간 (B·C·D) | 모델 안 실행끼리 (B·C·D) |", "|---|---|---|---|---|");
    for (const [judge, x] of Object.entries(cross)) L.push(`| ${judge} | ${pct(x.all)} | ${pct(x.within)} | ${pct(x.bcd)} | ${pct(x.withinBcd)} |`);
    L.push("", "- 모델 안 실행끼리 일치는 같은 모델을 다시 돌렸을 때의 흔들림이다. 모델 간 일치가 이보다 많이 낮으면 그 차이가 모델 때문에 생긴 편차다.");
    const later = JUDGE_VERSIONS.filter((j) => j !== "v1" && cross[j]);
    if (cross.v1 && later.length) L.push(`- B·C·D 모델 간 일치: v1 ${pct(cross.v1.bcd)} → ${later.map((j) => `${j} ${pct(cross[j].bcd)}`).join(", ")}. 높고 모델 안 흔들림과의 차이도 작아졌으면 질문 분해가 모델 편차를 줄인 것이다. 표본이 작아 몇 칸 차이는 우연일 수 있다.`);
    else L.push("- v1과 비교할 판정기 둘 다 모델 2개 이상으로 돌려야 편차가 줄었는지 비교할 수 있다.");
    setJson.crossModel = cross;
  }

  // 5. 칸별 판정: 어디서 틀리고 어디서 흔들리는가
  L.push("", "### 5. 칸별 판정 (다수결. 흔들린 칸은 실행별 개수, 굵은 글씨는 정답과 다른 칸, 정답 '-'는 사람이 판정하지 않은 칸)", "");
  L.push(`| 대본 | 칸 | 정답 | ${cs.map((c) => c.label).join(" | ")} |`, `|---|---|---|${cs.map(() => "---").join("|")}|`);
  const ids = [...new Set(cs.flatMap((c) => c.order))];
  for (const id of ids) {
    for (const k of KEYS) {
      const g = golds[set][id]?.[k]?.level ?? "-";
      const cells = cs.map((c) => {
        const ls = levelsOf(c.results[id] ?? [], k);
        const m = majority(ls);
        if (!m) return "-";
        const tally = [...new Set(ls)].map((l) => `${l[0]}${ls.filter((x) => x === l).length}`).join(" ");
        const text = new Set(ls).size > 1 ? `${m[0]} (${tally})` : m[0];
        // 정답이 없는 칸(예: A FAIL이라 판정하지 않은 칸)은 맞고 틀림을 표시하지 않는다
        return g === "-" || m === g ? text : `**${text}**`;
      });
      L.push(`| ${id} | ${k === "overall" ? "전체" : k} | ${g[0]} | ${cells.join(" | ")} |`);
    }
  }
}

const OUT = join(import.meta.dirname, "..", "results", "compare");
await mkdir(OUT, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
await writeFile(join(OUT, `compare_${stamp}.md`), L.join("\n") + "\n", "utf-8");
await writeFile(join(OUT, `compare_${stamp}.json`), JSON.stringify(json, null, 2), "utf-8");
console.log(L.join("\n"));
console.error(`\n저장: ${join(OUT, `compare_${stamp}.md`)}`);
