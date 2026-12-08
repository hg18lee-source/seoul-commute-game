# A2A 2차 로컬 구현 및 검증

## 규격과 처리 범위

- **A2A Protocol v1.0.0**, HTTP JSON-RPC 2.0. Agent Card의 interface와 모든 A2A 호출은 `A2A-Version: 1.0`을 사용한다. JSON-RPC 요청·응답은 `application/json`이다. [공식 규격의 version 협상](https://a2a-protocol.org/v1.0.0/specification/#36-versioning) · [JSON-RPC 바인딩](https://a2a-protocol.org/v1.0.0/specification/#9-json-rpc-protocol-binding)
- 버전 표기 대조: Agent Card `supportedInterfaces[0].protocolVersion`=`1.0`, Agent Card의 소프트웨어 `version`=`0.2.0`, HTTP 요청 헤더 `A2A-Version`=`1.0`, JSON-RPC 본문의 `jsonrpc`=`2.0`. 화면 머리말과 연결 정보는 모두 **A2A 1.0 / JSON-RPC 2.0**으로 표기한다.
- 서비스는 로컬 `127.0.0.1`만 수신한다. Agent Card는 `securitySchemes`/`securityRequirements`에 Bearer 방식을 선언한다. 같은 로컬 브라우저 화면에서 `POST /session`으로 임시 호출자 토큰을 받고, A2A 요청에 Authorization header로 보낸다. 토큰 원문은 브라우저 메모리와 HTTPS가 아닌 루프백 응답에만 있고 화면·URL·로그·Git에 쓰지 않는다. 서버는 토큰 해시와 호출자 ID를 메모리에 두며 토큰은 8시간, Task는 30분 후 만료한다.
- 저장소에서 실행 가능한 A2A 에이전트 역할 구현은 발견되지 않았다. 이번 라운드는 기존 게임·보고서/n8n과 별도의 로컬 QA 에이전트·화면만 추가했다. 화면과 명함에는 **로컬 자동 테스트 실행**이라고 표시하며 AI 리뷰라고 부르지 않는다.
- 첫 `SendMessage`가 실행 범위를 특정하지 않으면 `TASK_STATE_INPUT_REQUIRED`와 추가 질문을 같은 Task의 `status.message`와 `history`에 반환한다. 화면은 대기 중 새 요청 양식을 숨기고 작업 번호를 표시한다. 응답 버튼은 현재 Task ID와 contextId를 자동으로 넣어 보낸다. 완료 후 같은 화면에서 history·status·Artifact를 재조회한다.
- `GetTask` 및 `taskId` 보충은 인증 호출자의 소유 Task만 허용한다. 미존재와 타 호출자 Task 모두 `-32001 Task not found`를 반환해 존재 여부를 숨긴다. contextId 불일치도 거부한다.
- 요청별 `A2A-Version`을 검사한다. 이 Agent가 지원하는 값은 `1.0`뿐이며, 빠진 버전은 규격대로 `0.3`으로 해석해 `-32009 VersionNotSupportedError`를 반환한다. Content-Type이 아닌 JSON, 잘못된 JSON/JSON-RPC, 필수 필드 누락, 미지원 method/설정도 각각 프로토콜 오류로 거부한다.
- 지원 범위는 blocking `SendMessage`, `GetTask`, `text/plain`, `historyLength`다. `returnImmediately:true`, streaming, task cancel/list, push notification, tenant/custom metadata, 알 수 없는 파라미터/설정은 지원하지 않으며 무시하지 않고 오류로 반환한다. Agent Card에서 streaming/push를 `false`로 선언한다.

## 상태·결과 구분

- 실행기가 정상 종료하고 테스트가 모두 통과하면 `TASK_STATE_COMPLETED`와 `qa-run-result.md`를 반환한다.
- 테스트 프로세스가 TAP 요약과 실패 항목을 내면 테스트 검토 자체는 수행된 것이므로 `TASK_STATE_COMPLETED`와 `qa-findings.md`를 반환한다. 실패 수를 상태 설명과 Artifact에 일치시킨다. 이는 runner 실행 장애와 구분되며 실제 제품 원인은 별도 조사 대상으로 표시한다.
- 프로세스 시작 실패, timeout, 요약 없는 비정상 종료, runner 예외는 `TASK_STATE_FAILED` 및 `qa-execution-error.md`로 반환한다. Artifact에 결함 판정이 이뤄지지 않았다고 쓴다. 실행 장애를 완료/테스트 발견으로 위장하지 않는다.
- 실제 실행기는 `node --test test/journey.test.mjs test/npc.test.mjs`를 로컬 하위 프로세스로 실행하며 원시 stdout/stderr를 화면·Artifact로 내보내지 않는다. 이 검증에 운영 DB·계정·랭킹은 쓰지 않는다.

## 화면 실행 및 테스트

Node.js 22 이상에서 저장소 루트:

```sh
node a2a/server.mjs
```

`http://127.0.0.1:8042/`을 연다. 첫 화면에서 Agent Card와 범위를 확인하고 요청을 보낸다. 추가 질문이 나오면 표시된 작업 번호 옆 답변란을 사용한다. 화면은 `A2A-Version: 1.0`과 호출자 토큰을 자동 전송하고, 완료된 뒤 Task를 같은 번호로 재조회한다. 다른 포트는 `A2A_PORT=8043 node a2a/server.mjs`로 지정할 수 있다.

```sh
node --test a2a/a2a.test.mjs a2a/ui.browser.test.mjs
```

`a2a.test.mjs`는 실제 loopback HTTP 요청으로 Agent Card·버전/Content-Type·Bearer 인증·호출자별 Task 분리·같은 Task ID 보충·실제 여정/NPC 테스트 결과·runner 상태를 검증한다. 결과 객체만 주입하지 않는다. 별도 격리 fixture에서 의도적 assertion 실패를 실제 Node test runner로 발생시키고, 존재하지 않는 임시 실행 파일로 실제 `spawn` 시작 오류를 내며, interval 프로세스를 500ms 제한으로 실제 실행·종료시켜 timeout을 확인한다. 의도적 실패 fixture는 `a2a/test-fixtures/`에만 있고 `online-game/test/`의 기존 게임 테스트는 변경하지 않았다. `ui.browser.test.mjs`는 저장소 Playwright/Chromium으로 정상 흐름과 세 오류 결과를 실제 HTTP·화면에서 확인하고 desktop 1440px·mobile 390px 캡처와 오류 상태 화면을 저장한다.

## 이번 라운드 변경 파일

- `a2a/agent.mjs`, `a2a/server.mjs` — Agent Card/로컬 세션, A2A v1.0 요청 버전·JSON-RPC 2.0·인증·소유권·입력 검증, 실제 runner 프로세스 결과 분류, 정적 화면 서비스.
- `a2a/index.html`, `a2a/app.js`, `a2a/app.css`, `a2a/status.css` — 버전 표기가 맞는 명함→요청→Task 번호 고정 답변→history/Artifact 화면.
- `a2a/a2a.test.mjs`, `a2a/ui.browser.test.mjs` — API/권한/오류 상태 회귀, 실 브라우저 상호작용 검증.
- `a2a/test-fixtures/intentional-failure.fixture.mjs`, `a2a/test-fixtures/timeout.fixture.mjs` — 게임 테스트에 섞이지 않는 runner 실패·timeout fixture.
- `evidence/reviews/a2a-round2/desktop-flow.png`, `evidence/reviews/a2a-round2/mobile-flow.png`, `evidence/reviews/a2a-round2/execution-error-states.png` — 정상 및 오류 상태 브라우저 캡처.
- `a2a_changes.md`, `HANDOFF.md`, `NEXT_TASK.md` — 설계·검증·재개 안내.

## 검증 결과

- `node --check a2a/agent.mjs`, `node --check a2a/app.js` 통과.
- `node --test a2a/a2a.test.mjs a2a/ui.browser.test.mjs`: **6/6 통과**.
- 실제 여정·NPC test runner: **16/16 통과**. Browser는 desktop/mobile 모두 같은 완료 흐름을 확인했고 390px에서 문서 가로 overflow가 없었다.
- 검증 HTTP에서 Agent Card `protocolVersion: 1.0`과 `securityRequirements`, 미지정/0.3/1.0.0 버전 거부, Bearer 누락 401, text/plain 거부, 지원하지 않는 streaming/config 차단을 확인했다. 서로 다른 토큰으로 Task 읽기와 답변을 시도했을 때 `-32001`이 반환됐다. 허용된 호출에서는 답변에 같은 Task ID와 contextId가 자동 포함되고 결과 Artifact를 재조회했다.
- 별도 test fixture의 실제 assert 실패는 `COMPLETED`+`qa-findings.md` (1개 실패), 실제 nonexistent executable `spawn` 실패는 `FAILED`+`qa-execution-error.md` (`spawn_error`), 실행된 interval 프로세스의 500ms timeout과 종료는 `FAILED`+`qa-execution-error.md` (`timeout`)로 기록됐다. 세 경우 HTTP Task 상태·Artifact·화면 설명이 일치했다. 게임 테스트 파일에는 의도적 결함을 넣지 않았다.
- 버전 회귀는 Agent Card interface, agent software version, `A2A-Version` HTTP header, JSON-RPC `jsonrpc` 본문, 사용자 화면 문구를 각각 검사해 용어 혼동이 없음을 확인했다.
- `git diff --check` 통과. 운영 DB·계정·기록·환경 변수·기존 게임/보고서 코드는 변경하지 않았다. 커밋·push·배포하지 않았다.
- 이번 변경분의 별도 읽기 전용 독립 재검토에서 화면/Agent Card/HTTP/JSON-RPC 버전 일치, 세 실제 하위 프로세스 시나리오의 상태·Artifact 구분, 브라우저 검증 코드를 확인해 **통과, 잔여 finding 없음** 판정을 받았다. 리뷰어는 파일을 수정하거나 테스트를 재실행하지 않았다. 실행 검증 근거는 위 6/6 테스트 결과다.

## 실제 AI 연결 시 필요한 조건과 미검증

- 실행 방식: 승인된 모델 제공자를 먼저 선택하고 서버에서 API SDK/Responses 요청을 하거나, 이용 조건이 확인된 로컬 agent CLI를 자식 프로세스로 실행해야 한다. 요청·추가 입력을 provider 대화에 연결하고, provider 결과를 Task의 `input-required`/`working`/`completed`/`failed` 및 Artifact에 변환한다. 현재에는 이 실행기가 없다.
- 인증: 브라우저 호출자 토큰은 이 로컬 A2A 서비스 권한일 뿐 모델 인증이 아니다. 모델 자격은 provider 프로젝트에 별도로 발급된 서버 전용 API 키/OAuth를 비밀 저장소나 Git 밖의 환경 변수에서 읽어야 한다. 토큰/비밀번호를 브라우저, 로그, 리포트, Git에 넣지 않는다. Codex 로그인이나 ChatGPT 구독을 API 자격으로 추정하지 않는다.
- 비용: OpenAI API를 택한다면 ChatGPT와 API 사용료는 별도이며, eligible Pro/Business 계정의 선택적 API credit은 소유 조직·사용 가능 조건을 확인해야 한다. 모델별 입력/출력 token, 도구·저장소 사용료가 합산되며 요율은 선택 시점의 공식 가격표로 계산하고 월별 한도/알림을 설정해야 한다. 모델·provider 선택 전에는 비용 견적을 낼 수 없다. 현재 구현은 AI 호출을 하지 않아 AI API 비용이 없다. [OpenAI API 인증 예시](https://platform.openai.com/overview) · [ChatGPT/API 별도 결제](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform) · [OpenAI API 가격표](https://platform.openai.com/pricing/)
- A2A SDK 교차 구현 호환성, 외부 AI·인증·유료 호출, refresh 이후 임시 세션 복구, streaming/알림, 동시 요청 부하는 미검증이다. 서비스는 loopback 개발용이며 Production에 배포하지 않는다.
