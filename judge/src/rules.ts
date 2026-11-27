// 0단계: LLM 없이 하는 규칙 검사. 여기서 나온 값은 판정이 아니라 2단계에 넘기는 "신호"다.
// 예: 차단 안내 문구가 원문에 있다고 바로 FAIL을 주지 않는다. 커뮤니티 사이드바의
// "[삭제된 게시물]" 같은 문구도 걸리기 때문에, 최종 판단은 LLM이 원문 전체를 보고 내린다.

import type { OrderInversion, RuleSignals, ScriptFile, SectionMap } from "./types.ts";

const NON_CONTENT_PATTERNS: Array<[RegExp, string]> = [
  [/비정상적인\s*접속/, "비정상 접속 안내"],
  [/접속(을|이)?\s*(제한|차단)/, "접속 제한·차단 안내"],
  [/로그인(이|을)?\s*(필요|해\s*주세요|후\s*이용)/, "로그인 요구"],
  [/(페이지|게시물|게시글)(을|를)?\s*찾을\s*수\s*없/, "페이지 없음"],
  [/(삭제된|존재하지\s*않는)\s*(게시물|게시글|페이지)/, "삭제·없는 게시물"],
  [/권한이\s*없/, "권한 없음"],
  [/(403\s*Forbidden|404\s*Not\s*Found|Access\s*Denied)/i, "HTTP 오류"],
  [/(captcha|로봇이\s*아닙니다|자동입력\s*방지)/i, "봇 확인"],
];

/** 이보다 짧은 원문은 "정보가 부족할 수 있음" 신호를 낸다 */
export const THIN_SOURCE_CHARS = 300;

export function splitParagraphs(source: string): string[] {
  return source
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function digitTokens(text: string): string[] {
  return (text.match(/\d[\d,.]*\d|\d/g) ?? []).map((x) => x.replace(/,/g, ""));
}

export function ruleSignals(script: ScriptFile): RuleSignals {
  const src = script.source;
  const srcNoComma = src.replace(/,/g, "");
  const nonContentHits = NON_CONTENT_PATTERNS.filter(([re]) => re.test(src)).map(([, label]) => label);

  // 대본의 숫자가 원문에 그대로 있는지. 단위 표기 차이(70퍼센트 vs 70%)는 숫자만 비교해서 흡수한다.
  const missing = new Set<string>();
  for (const s of script.sections) {
    for (const d of digitTokens(s.text)) if (!srcNoComma.includes(d)) missing.add(d);
  }

  return {
    sourceChars: src.length,
    thinSource: src.length < THIN_SOURCE_CHARS,
    nonContentHits,
    numbersNotInSource: [...missing],
    orderInversions: [],
  };
}

/**
 * 1단계에서 받은 "대본 섹션 ↔ 원문 문단" 대응표로 순서가 뒤집힌 곳을 찾는다.
 * 첫 섹션(훅)은 원문 어디서든 재료를 당겨 오는 게 정상이라 제외한다.
 * 뒤 섹션이 쓰는 문단이, 앞 섹션이 쓰는 문단보다 원문에서 앞에 있으면 뒤집힘 후보다.
 * 넓은 범위를 묶은 섹션 때문에 오탐이 날 수 있어 최종 판단은 2단계 LLM이 한다.
 */
export function orderInversions(map: SectionMap[]): OrderInversion[] {
  const body = map
    .filter((m) => m.section > 1 && m.paragraphs.length > 0)
    .sort((a, b) => a.section - b.section);
  const out: OrderInversion[] = [];
  for (let i = 0; i < body.length; i++) {
    for (let j = i + 1; j < body.length; j++) {
      const a = body[i];
      const b = body[j];
      const maxA = Math.max(...a.paragraphs);
      const earlier = b.paragraphs.filter((p) => p < maxA && !a.paragraphs.includes(p));
      if (earlier.length > 0) {
        out.push({
          earlierSection: a.section,
          laterSection: b.section,
          detail: `S${a.section} → P${maxA}, 뒤에 오는 S${b.section} → P${earlier.join(", P")} (원문 순서와 반대)`,
        });
      }
    }
  }
  return out;
}
