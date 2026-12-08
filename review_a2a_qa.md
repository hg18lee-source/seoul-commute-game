# A2A 최종 QA·보안 재검토

HEAD는 `e7ff42cc541629c8857fbb7175673e9650ddf5a4`다. 추적 diff에는 `HANDOFF.md`, `NEXT_TASK.md`만 있으며, 미추적 A2A 구현은 이전 리뷰의 검증 범위와 현재 소스를 직접 대조했다. 이번 검토는 버전 문구와 실제 하위 프로세스 결과 처리에 집중했다. [변경 보고서](a2a_changes.md)

| 최종 확인 항목 | 판정 | 근거 |
| --- | --- | --- |
| 프로토콜 표기 | **통과** | Chromium 머리말과 펼친 연결 정보에서 `A2A 1.0 / JSON-RPC 2.0`을 확인했다. 실제 요청의 `A2A-Version: 1.0`, 본문의 `jsonrpc: "2.0"`, Agent Card의 인터페이스 `protocolVersion: "1.0"`이 일치했다. Agent Card의 소프트웨어 버전은 별도로 `0.2.0`이었다. |
| 실제 테스트 assertion 실패 | **통과** | 격리 fixture에서 실제 Node 테스트를 실패시켰다. HTTP Task는 `TASK_STATE_COMPLETED`와 `qa-findings.md`를 반환했다. 화면은 ‘자동 테스트 실행 완료’와 ‘실패 항목 1개를 발견’을 함께 표시했고 Artifact도 실패 1개를 기록했다. |
| 실제 프로세스 시작 실패 | **통과** | 존재하지 않는 임시 실행 파일로 시작 오류를 발생시켰다. HTTP Task는 `TASK_STATE_FAILED`, Artifact는 `qa-execution-error.md`의 `spawn_error`였다. 화면에서 ‘실행 실패’와 프로세스를 시작하지 못했다는 설명을 확인했다. |
| 실제 시간 초과 | **통과** | 종료되지 않는 격리 Node 프로세스에 500ms 제한을 적용했다. 코드는 종료 신호를 보내고 자식의 `close` 이후 결과를 반환한다. HTTP Task는 `TASK_STATE_FAILED`, Artifact는 `qa-execution-error.md`의 `timeout`이었다. 화면에도 제한 시간 초과와 실행 실패가 표시됐다. [시간 초과 캡처](evidence/reviews/a2a-round2/execution-error-states.png) |
| 외부 SDK 호환성과 실제 AI 연결 | **미검증** | 외부 SDK 교차 호출과 모델 실행은 확인하지 않았다. 현재 검증 대상은 로컬 자동 테스트 실행기다. |

실제 loopback HTTP 테스트 파일에서 4/4가 통과했다. Chromium은 오류 시나리오 하나만 선별해 세 결과를 확인했고, 여기에 화면·HTTP·Agent Card 버전 대조를 추가했다. 임시 테스트 사본에서 캡처 저장을 제거해 기존 증거 파일을 보존했다. 최종 확인 범위에서 미통과 항목은 없었다.

## 이전 2차 검토 기록

HEAD `e7ff42cc541629c8857fbb7175673e9650ddf5a4`. 추적 diff는 `HANDOFF.md`, `NEXT_TASK.md` 두 문서다. 미추적 `a2a/`의 실행기·서버·화면·테스트와 `a2a_changes.md`를 이전 QA 판정에 대조했다. [변경 보고서](a2a_changes.md)

| 항목 | 판정 | 직접 검증과 근거 |
| --- | --- | --- |
| 추가 질문 답변의 Task ID·contextId | **통과** | 1440×980 및 390×844 Chromium에서 추가 질문이 나오면 새 요청 양식이 숨겨지고 답변 양식이 표시됐다. 브라우저가 실제로 보낸 `SendMessage`에 최초 응답의 Task ID와 contextId가 모두 포함됐고, 완료 응답에서도 같은 값이 유지됐다. |
| 결과 재조회와 새 요청 구분 | **통과** | 두 화면에서 재조회 버튼은 `GetTask`를 보내 같은 Task ID와 Artifact ID를 반환했다. 새 요청 버튼을 누르고 제출하면 기존 ID 두 개 없이 `SendMessage`가 전송되고 새로운 Task ID와 contextId가 발급됐다. |
| 미지원 버전·Content-Type | **통과** | 실 HTTP에서 버전 누락, `0.3`, `1.0.0`을 `-32009`로 거부했다. 지원 버전 `1.0`에서 JSON-RPC 본문을 `text/plain`으로 전송하면 `-32005`로 거부했다. 이전에 무시하던 `returnImmediately:true`도 미지원 오류로 처리하며, blocking 요청에서 `historyLength`를 적용하는 코드를 확인했다. [HTTP 테스트](a2a/a2a.test.mjs#L39) · [서버 검증](a2a/agent.mjs#L196) |
| 다른 호출자의 조회·답변 차단 | **통과** | 실제로 발급한 서로 다른 Bearer 토큰 두 개로 검증했다. 두 번째 토큰으로 첫 번째 호출자의 대기 작업을 읽거나 정확한 Task ID·contextId로 답변해도 `-32001`을 받았다. 완료 후 타 호출자 조회도 차단됐고, 토큰 누락은 HTTP 401이었다. [HTTP 테스트](a2a/a2a.test.mjs#L80) |
| 테스트 실패 발견과 실행 장애 구분 | **통과 · 주입 검증 범위** | runner 결과를 주입한 실제 HTTP 테스트에서 실패 항목 1개는 `COMPLETED`와 `qa-findings.md`, runner 예외는 `FAILED`와 `qa-execution-error.md`로 반환됐다. 실행 오류 Artifact에 내부 예외 문구가 노출되지 않았다. 이전 Artifact의 스트리밍 전용 필드도 제거됐다. [HTTP 테스트](a2a/a2a.test.mjs#L121) · [결과 매핑](a2a/agent.mjs#L114) |
| 로컬 자동 테스트 표시 | **통과** | 두 화면의 완료 Artifact에서 ‘AI 모델 검토 아님’을 직접 확인했다. UI는 테스트 결과를 표시하며, 코드상 실제 Node 여정·NPC 테스트 프로세스가 실행된다. 정상 HTTP 테스트에서 16개 통과를 확인했다. 모델 연동은 현재 구현 범위에 없다. [실행기](a2a/agent.mjs#L77) |

## 실행 결과와 한계

- 임시 loopback 포트에서 `node --test a2a/a2a.test.mjs` **3/3 통과**. 별도의 Chromium 검증으로 두 화면 크기에서 답변, 재조회, 새 요청, AI 사용 범위 표시, 가로 overflow 여부를 직접 확인했다. `git diff --check`도 통과했다.
- **미검증.** 실제 게임 테스트 실패를 유발하거나 OS 수준의 spawn 실패·타임아웃을 발생시키는 검증, 두 오류 상태의 브라우저 렌더링, 전체 A2A 규격 및 외부 SDK 상호운용성은 이번 검증에 포함하지 않았다.
- 게임·튜토리얼·보고서 소스에는 이번 변경 diff가 없다. 운영 연동은 재검증하지 않았다.
