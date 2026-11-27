# 자체 제작 가상 예제

판정기 실행 방법을 보여 주려고 만든 예제입니다. 원문과 대본 모두 과제 제출용으로 새로 작성했습니다. 등장하는 도서관, 리그, 사이트는 실제로 없습니다.

**이 예제는 실제 쇼더스 대본이 아니며, 문서에 보고한 성능 지표(검증용·추가 검증용 일치율 등)에 포함하지 않았습니다.** 예제마다 판정기를 몇 번 실행하는지, 어떤 모델을 쓰는지에 따라 결과가 달라질 수 있습니다.

| 파일 | 의도한 상황 | 참고한 실제 사례 |
|---|---|---|
| `ex01_pass.json` | 원문의 조건과 범위를 그대로 전한 대본 | - |
| `ex02_exception_dropped.json` | 등록 인원 제한에서 "만 19세 이하는 제외"라는 예외가 빠진 대본 | s13 (U-22 예외 누락) |
| `ex03_blocked_page.json` | 원문이 게시글이 아니라 접속 차단 안내문인 경우 | s08 (IP 차단 페이지) |

`ex02`, `ex03`의 `expected_issue`는 예제를 만들 때 의도한 문제입니다. 사람이 평가 기준 v3.3으로 라벨링한 정답이 아닙니다.

입력 형식은 `data/scripts/`의 판정기 입력 파일과 같습니다. 예제에만 `synthetic`, `note`, `expected_issue` 필드가 더 있으며, 판정기는 이 필드를 읽지 않습니다.

```bash
cd judge
node src/cli.ts --rules-only ../examples/*.json   # API 키 없이 0단계 규칙 검사
node src/cli.ts ../examples/ex02_exception_dropped.json   # LLM 판정 (LLM_API_KEY 필요)
```
