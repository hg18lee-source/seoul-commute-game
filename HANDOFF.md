# 서울 출근 게임 인수인계

## 2026-12-08 A2A QA 로컬 서비스 (최신)

- **구현 완료:** 로컬 A2A 자동 테스트 서비스. Agent Card 확인, Task 생성·ID 유지 보충, 호출자별 Task 권한, 실행 결과와 장애 Artifact 반환을 지원한다. 이를 AI 리뷰라고 표시하지 않는다.
- **미검증:** 외부 A2A SDK 간 호환성 및 전체 규격 상호운용성.
- **미연결:** 실제 AI 모델 실행과 모델 제공자 인증. Codex/ChatGPT 구독을 API 인증으로 사용하지 않는다.
- **실행:** 저장소 루트에서 `node a2a/server.mjs` 실행 후 화면 주소 `http://127.0.0.1:8042/`을 연다.
- 화면은 **A2A 1.0 / JSON-RPC 2.0**으로 표기한다. Agent Card protocolVersion, HTTP `A2A-Version: 1.0`, JSON-RPC 본문 `jsonrpc: 2.0`을 대조했다.
- 격리 runner에서 실제 assertion 실패, 실제 spawn 시작 오류, 실제 timeout 및 종료를 API와 Chromium 화면에서 검증했다. HTTP/UI 테스트 6/6, 여정·NPC 테스트 16/16, `git diff --check`, 독립 리뷰가 통과했다. 캡처와 재현은 [a2a_changes.md](a2a_changes.md)에 있다.
- 운영 DB·계정·기록·환경 변수 및 기존 게임·보고서 코드는 변경하지 않는다. A2A 구현·테스트·문서·검토 결과는 GitHub `handoff/resume`에 보존하며, 이 작업에서 Vercel 배포는 하지 않는다.

## 2라운드 로컬 변경

버스의 열린 뒷문에 벨 위치·조작 안내를 추가하고 승강장 진입 카메라와 표지 배치를 조정했다. 격리 DB에서 지하철과 버스 연속 플레이를 확인했다. 데스크톱 계단·통로 왕복 검증에서 발견한 계단 카메라 전환을 보간하고, 수정 후 동일 동선과 독립 검토를 통과했다. 게임 배포 커밋 `05f674e17a17a68e20ea454633886331e1a43e74`를 원격 `handoff/resume`에 푸시했다. Vercel Preview와 Production이 같은 커밋을 가리키며 Production 배포 `dpl_GZ2j1vcSpdDWoZUQMjxsMHhiDdqP`는 READY다. 공개 별칭은 https://seoul-commute-online.vercel.app/ 이다. 390px·1440px 공개 화면과 번들 해시를 확인했다. 전체 근거는 [round2_changes.md](round2_changes.md)에 기록했다.

## 2라운드 Production 배포 완료

게임 배포 커밋 `05f674e17a17a68e20ea454633886331e1a43e74`를 GitHub `handoff/resume`에 푸시했다. Preview `dpl_13WLMmo4y57Rojx1Hv3cCHHuAHRn`과 Production `dpl_GZ2j1vcSpdDWoZUQMjxsMHhiDdqP` 모두 해당 커밋을 사용한다. Production은 READY이며 공개 별칭은 https://seoul-commute-online.vercel.app/ 이다. 공개 `game.js` 및 `world.js` 해시와 390px·1440px 화면을 확인했다. 세부 기록은 [round2_changes.md](round2_changes.md)에 있다.


## 2026-12-08 WSL 재개 및 검증 상태

- 원격 `handoff/resume`의 시작 SHA는 `740bfc61d7501164d67337d60120cf6989379ff1`이다. `31ff7778c86e3f30a047f57aeeade338dc128d99` 이후의 문서 커밋이며 기존 로컬 `10372a7`에서 fast-forward했다.
- 카메라는 지하 동선의 두 굽이를 기준으로 진행 방향을 담는다. 통로 내측 모서리의 카메라 경로를 제한하고, 좁은 곳에서 대체 위치를 사용하며, 근접 표지판과 캐릭터 모델의 가시성을 조정했다. 대합실·승강장 진입 첫 프레임에 카메라를 초기화한다.
- 기존 버스 실패 안내와 재도전/메인 화면을 유지했다. 종점 예외 때문에 벨 없이 목적지에서 내릴 수 있었던 경로를 클라이언트와 서버에서 막았고, 정류장 사이에 벨 상태를 유지한다.
- [이번 전후 캡처](evidence/reviews/2026-12-08-camera/)는 실제 Chromium 390×844와 1440×900에서 저장했다. 계단과 통로는 실제 게임의 `World.move`로 이동했고, 대합실·승강장은 장면 초기화 진입점을 호출했다. 격리 DB 기반 공식 플레이와 별개인 렌더링 검증이다.
- 여정/NPC·결과·관리자·튜토리얼·보고서 테스트, 빌드 및 독립 코드 검토를 수행했다. 격리 PostgreSQL은 Unix와 TCP 소켓 생성 모두 권한 오류로 차단됐다. 안쪽 모서리에서 역방향으로 걷는 일부 위치는 카메라가 한 프레임에 약 0.54m 움직일 수 있다. 전체 카메라 시야·떨림 승인, 공식 브라우저 경로, 버스 실패/완주 DB 기록 대조, Preview 상호작용 검증은 남아 있다.
- 로컬 커밋을 만들었으며 Git 푸시는 셸의 GitHub DNS 조회 실패로 차단됐다.
- 제공된 Preview는 Vercel 로그인으로 이동한다. 기존 Production은 HTTP 200을 반환하며 공개 `game-assets/12c899f84a5040ad/game.js` SHA-256은 `6b0a3648939dc901485cba9507e7d344df88f0ab42088afaae397143ac15c117`로 이전 배포 기록과 일치한다. 이번 변경을 배포한 기록은 없다.


## 2026-12-08 재개 상태 (이 항목이 가장 최신)

- Windows 개발 환경: 저장소 `C:\Users\dohee\Downloads\AWS프로젝트\seoul-commute-game-git`, 브랜치 `handoff/resume`. 재개 전 원격과 로컬 HEAD 모두 `10372a748133ba12a92a726cf6698823b6a366f7`였고 작업 트리는 깨끗했다. 이 아래의 변경은 이 기준 위에서 진행 중이며, 다음 재개 시 `git status`, `git log`, 원격 HEAD부터 다시 확인한다.
- Windows에서 Node `v22.17.0`, npm `10.9.2`, Vercel CLI `66.6.0`을 확인했다. `online-game/.vercel/project.json`으로 기존 Vercel 프로젝트 연결이 존재하고 CLI 로그인 사용자는 `hg18lee-3146`이다. 비밀값·토큰은 출력하거나 수정하지 않았다. 로컬 개발 서버는 격리 DB를 사용해 `127.0.0.1:8038`에서 동작 중일 수 있다.
- 버스 260번 목적지에서 벨을 누르지 않은 경우 “하차벨을 누르지 않아 충정로역에서 내리지 못했습니다.”로 실패 처리하고 재도전/메인 화면을 제공하도록 수정했다. 벨 상태를 서버 차량 이동 검증에서 그대로 보존하며, 시간·이동 판정은 넓히지 않았다. 벨 사용 정상 하차/완주와 벨 미사용 실패 및 공식 기록 제외를 테스트에서 확인한다.
- 모바일 390×844 브라우저에서 실제 플레이를 재개해 계단과 하부 통로까지 이동했다. 포탈은 보였으나 벽/표지판이 화면을 크게 가리는 구간이 다시 관측되었다. 대합실·승강장까지의 통과와 데스크톱 화면은 확인하지 못했다. `evidence/reviews/2026-12-08-resume/after-camera-390-lower.png` 등 저장된 이미지는 최신 방향 추적 전 버전이므로 최종 통과 증거로 쓰지 않는다. 카메라 시야 문제는 미완료이며 다음 컴퓨터에서 재개할 때 우선 처리한다.
- 마지막 `npm run build`에서 여정/NPC 테스트 15/15 통과, 빌드 성공, `git diff --check` 통과. 더 앞선 이번 재개 과정의 격리 DB 전체 테스트는 30/30 통과했다. 코드 diff 독립 검토는 버스와 방향 기반 카메라에서 논리 차단 사항이 없다고 확인했으며, 모바일 시각 확인은 미완료로 남겼다.
- 관련 구현 커밋 `b1d9f6dcdd24562a1925e70772cdf7c39e661846`은 `handoff/resume`에 생성·푸시했고, 확인 시 원격 SHA도 일치했다. 이 상태와 Preview 정보를 기록한 문서 전용 후속 커밋 `56b1cd9cf3cd2fe419ba238e9c03ec58d1136f45`도 푸시했다.
- Vercel Preview `dpl_EtEPBuHZNLcx2S4GkmLGqKmywKCZ`가 READY: https://seoul-commute-online-14xmzxkm1-htsq.vercel.app. deployment metadata의 `sourceCommit`은 위 커밋과 일치한다. 깨끗한 커밋 아카이브를 배포했고 `game-assets/12c899f84a5040ad/game.js` SHA-256 `6B0A3648939DC901485CBA9507E7D344DF88F0AB42088AFAAE397143AC15C117`이 빌드 산출물과 일치한다. Preview 접근은 Vercel 인증 보호 상태여서 일반 공개 브라우저의 상호작용 검증은 하지 않았다.
- 사용자의 명시 요청에 따라 같은 `31ff7778c86e3f30a047f57aeeade338dc128d99` 커밋을 Production에 배포했다. 배포 `dpl_Hw8Wsmo331cAWNPJaNPJLch4Gfbd`는 READY이며 alias는 https://seoul-commute-online.vercel.app. 공개 주소 HTTP 200, `sourceCommit`, `handoff/resume` ref, 그리고 `game-assets/12c899f84a5040ad/game.js` SHA-256 `6B0A3648939DC901485CBA9507E7D344DF88F0AB42088AFAAE397143AC15C117` 일치를 확인했다. 다만 실제 모바일 하부 통로의 벽/표지판 가림은 남아 있고 전체 동선 및 데스크톱 확인은 미완료다. 다음 작업은 공개 상태를 유지한 채 이 시야 문제와 실제 브라우저 검증을 이어간다.

## 2026-12-07 최신 재개 안내 (과거 기록보다 우선)

현재 본편 브랜치는 `handoff/resume`이다. 최신 기능 기준 커밋은 `4cfef42f928bb921cc1a511543d3cde4b8034597`이며 이 인수인계 문서의 후속 커밋도 함께 받는다. 과거 문서의 11월 기준 SHA로 돌아가지 않는다.

- 먼저 [NEXT_TASK.md](NEXT_TASK.md)를 읽고 남은 버스 실패 안내·카메라 수정 작업을 이어간다.
- 본편: `online-game/`, 튜토리얼: `tutorial/`, 보고서/n8n: `automation/`.
- 새 WSL에서는 `bash scripts/resume-home.sh setup`으로 의존성과 빌드를 준비한다.
- 로컬 플레이: `bash scripts/resume-home.sh play` (임시 격리 DB, 기본 8034).
- 코드 작업에는 운영 인증키가 필요하지 않다. 운영 키를 새로 만들거나 비밀번호를 재설정하지 않는다.
- 공개 게임: https://seoul-commute-online.vercel.app/
- 관리자: https://seoul-commute-online.vercel.app/administrator
- 보고서: https://docs.google.com/spreadsheets/d/1nH4ZRhHzFIlb_cM5LgZZ9rmpHfmC7OKWkMpCDRRvaWs/edit#gid=0
- Production 확인: `dpl_8PY5Etpu1ezjCySGmRqrFtaVcgcX`, https://seoul-commute-online-b9nn9q77j-htsq.vercel.app
- 최근 검증: 한글 보고서, 전송 상태 카드, 2분 예약 Sheets 갱신, 390/1440px 관리자 화면, 독립 검토 통과.
- 오늘 중간 보고서는 2분, 전날 마감은 서울 00:10 일정이다. 실제 다음 날 00:10 관측은 아직 하지 않았다.
- n8n과 연결 프로그램은 현재 컴퓨터 WSL에서 동작한다. 집에서 코드 작업을 시작해도 자동화가 자동 이전되는 것은 아니다. 두 컴퓨터에서 동시에 같은 시트 예약을 켜지 않는다.
- Discord는 미연결·비활성이다. 상시 서버 이전과 중단 날짜 전체 보충은 미구현이다.

### 인증 정보와 실행 데이터 (Git 제외)

`~/.local/share/commute-n8n/`에는 n8n DB/암호화 설정, runner.env, Google JSON키, runner-google.sqlite가 있다. `~/.local/share/seoul-commute-online/administrator.password`는 운영 관리자 비밀번호 보관 파일이다. 이 파일들은 GitHub에 올리지 않는다. 자동화를 집으로 이전할 때만 별도 암호화 전송하고, 원본 예약을 중지한 후 새 위치를 켠다. 코드 작업만 이어갈 때는 이전이 필요 없다.


본편 재개 브랜치는 `handoff/resume`이다. 본편 코드 기준은 관리자 대시보드 커밋 `0511ea82dbb969357766a28828c528517e04f219`이며, 이 문서는 그 위의 인수인계 커밋에 들어 있다. 정확한 인수인계 SHA는 체크아웃 후 `git rev-parse HEAD`로 확인한다.

## 보존 브랜치

| 브랜치 | 기준 또는 보존 커밋 | 내용 |
| --- | --- | --- |
| `codex/admin-dashboard-review` | `0511ea8` | 운영 요약, API·요청 이력, 집계 근거 UI |
| `codex/release-daily-completions` | `3125232` | 공식 완주 집계 마이그레이션과 배포 검증 |
| `codex/station-entrance-connection`, `codex/production-entrance-integration`, `codex/platform-exit-guide`, `codex/current-official-rankings` | `c2f7551` | 우측 승강장 출구 안내 및 기존 작업 포인터 |
| `codex/tutorial-public-release`, `codex/local-tutorial-integration`, `codex/ai-commute-tutorial`, `codex/vercel-build-fix` | `f824155`, `0bf4952`, `40c2931`, `73fa298` | 튜토리얼의 통합과 독립 시안, 빌드 수정 이력 |
| `feature/official-online`, `feature/production-graphics` | `28de9a1`, `303e067` | 인증·랭킹·관리자, 입구·장면 자산 |
| `handoff/platform-local` | `efd3e29` | 역 계단·통로, 이동 안내, 공식 판정과 테스트의 로컬 변형 |
| `handoff/tutorial-id-local` | `ad60bc4` | 가입 ID 규칙과 튜토리얼 UX·테스트의 로컬 변형 |
| `handoff/official-online-local` | `fa6dfb8` | 온라인 운영 문서 미커밋 변경 |
| `handoff/prototype-game` | `a697744` | 그래픽 검토용 시안, Worker와 플레이 코드, 배포 가능한 자산 |

기존 Pages `main`의 확인된 로컬 커밋은 `1eac00e`다. Sites 시안의 `main`은 별도 이력 `9ae67c6`이며 프로토타입 브랜치의 부모로 보존했다. 배포용 임시 clone의 스테이징은 기존 Pages 루트 파일 11개 삭제뿐이었으며 별도 로컬 패치로 보존했다.

## 현재 상태

- 본편에는 튜토리얼, ID 유효성 검사, 로그인과 공식 코스 랭킹, 공덕역 계단·통로와 출구 안내, 공식 완주 자동 집계, 관리자 필터 및 집계 근거·재계산 화면이 있다.
- 집계는 서울 날짜 및 현재 코스별 공식 규칙으로 저장된 `commute_records`를 조회한다. 튜토리얼·실패·무효·이전 규칙 플레이는 제외한다. 동일 플레이 재제출과 동시 완료, 원본 기록 대조는 격리 DB 통합 테스트 대상이다.
- 2026-11-23 보관된 Production 검증 기록은 `3125232` 번들 일치와 관리자 로그인, 집계·근거·실행 이력·재계산 검증을 기록한다. 당시 실제 신규 운영 완주에 따른 자동 갱신은 관측하지 않았다. `0511ea8`은 Preview 배포 기록이 있고 Production 승격은 미확인이다. 이번에 공개 호스트 DNS 조회에 실패해 현재 운영 버전을 실시간으로 확인하지 못했다.
- 플랫폼 로컬 스냅샷 변경 21개 파일 중 6개, 튜토리얼 로컬 스냅샷 13개 중 11개가 관리자 기준 트리와 다르다. 브랜치별 차이를 검토한 뒤 필요한 변경만 선택한다. 공식 집계와 브라우저 두 코스 완주 재현이 다음 확인 사항이다.

## 새 컴퓨터에서 실행

Linux 또는 WSL의 일반 사용자 환경에서 Git, Node.js 22.x와 npm, PostgreSQL 서버 도구(`pg_config`, `initdb`, `pg_ctl`, `createdb`), WebGL 2 브라우저가 필요하다. Ubuntu에서는 `sudo apt install postgresql libpq-dev`로 서버 도구를 설치할 수 있다. Node 22.23.5, npm 10.9.9, PostgreSQL 18.6 바이너리로 확인했다. 정적 시안·준비 스크립트에는 Python 3이 필요하다.

원격 브랜치가 확인된 뒤 실행한다.

```bash
git clone --branch handoff/resume https://github.com/hg18lee-source/seoul-commute-game.git
cd seoul-commute-game
git rev-parse HEAD
npm --prefix online-game ci --engine-strict
npm --prefix online-game run build
node --test tutorial/tests/*.test.mjs
bash tutorial/run-local.sh --test
bash tutorial/run-local.sh --admin 개발관리자
```

터미널에 개발 관리자 비밀번호를 입력한다. 서로 다른 문자가 8개 이상인 20~128자를 사용한다. 본편은 `http://127.0.0.1:8034/`, 관리자 로그인은 `http://127.0.0.1:8034/?admin=1`, 대시보드는 `http://127.0.0.1:8034/administrator`에서 연다. 실행기가 별도 로컬 소켓의 임시 DB와 랜덤 pepper를 만든다. 종료 시 해당 DB와 개발용 기록을 정리한다.

지속형 개발이 필요하면 `online-game/.env.example`을 같은 폴더의 `.env.local`로 복사하고, **격리된 개발 DB**의 `DATABASE_URL`과 로컬용 `PASSWORD_PEPPER`를 설정한다. pepper는 `openssl rand -hex 32` 등으로 새로 생성하고 해당 개발 DB를 유지하는 동안 같은 값을 쓴다. 같은 폴더에서 `npm run migrate`, `npm run admin:create -- 개발관리자`, `npm run dev`를 순서대로 실행한다. 통합 테스트에는 폐기 가능한 별도 `TEST_DATABASE_URL`을 사용한다.

## 자산과 별도 설정

- GLB, 텍스처, Three.js 및 라이선스는 Git에서 내려받는다. 검사한 Git 객체 중 100 MiB 제한을 넘는 파일이 없어 LFS는 현재 실행에 필요하지 않다. 향후 LFS 자산이 추가된 브랜치는 Git LFS 설치 후 `git lfs install && git lfs pull`로 실파일을 받는다.
- DB 연결 문자열과 pepper는 각 환경의 보안 저장소에서 준비한다. 운영·Preview의 DB와 기존 계정용 pepper는 환경별로 관리한다. 교통 API를 쓸 때 `SEOUL_OPENAPI_KEY`, `DATA_GO_KR_SERVICE_KEY`를, 배포 환경의 주기 작업에는 `CRON_SECRET`을 해당 환경에서 설정한다. 관리자 비밀번호, 토큰, 쿠키, 키, 운영 덤프는 별도 보안 보관 대상이다.
- 출처·재배포 권리가 미확인인 시안 참조 이미지는 원본 컴퓨터의 프로토타입과 로컬 전용 스냅샷에 있다. 본편 실행에는 저장소의 최적화 자산을 사용한다. 원본이 필요한 검토 화면과 라이선스는 [ASSET_TRANSFER.md](ASSET_TRANSFER.md)를 확인한다.
- 로컬 실행은 이전 작업 폴더의 절대 경로나 `/tmp/commute-tools` 설치에 의존하지 않는다. 임시 PostgreSQL은 실행 때 생성한다. [scripts/release](scripts/release)의 스크립트는 이전 수동 릴리스 절차의 소스다. 향후 승인된 릴리스에서만 별도 Vercel CLI 로그인, 프로젝트 연결 JSON(`VERCEL_LINK_FILE`), 영수증 경로(`RELEASE_RECEIPT_DIR`), 격리 Preview 환경을 준비한다. 릴리스 스크립트의 Bash 구문만 확인했다.

## 검증 및 재개 순서

1. 새 clone에서 위 설치·빌드를 실행한다. 이번에는 로컬 저장소를 별도 임시 경로에 새 clone하고 npm 캐시로 lockfile 설치와 빌드, 여정·NPC·튜토리얼 테스트를 확인했다. 독립 검토에서는 관리자 대시보드 테스트도 통과했다. PostgreSQL 바이너리는 시작을 시도했으나 현재 샌드박스의 Unix 소켓 생성 제한으로 DB 통합 테스트와 브라우저 완주를 확인하지 못했다.
2. 관리자 개발 계정과 별개의 플레이어 계정을 만든다. 튜토리얼을 끝낸 뒤 버스 및 지하철을 각 한 번 완주한다. 관리자 집계의 건수·최단 시간·원본 플레이 ID를 격리 DB 기록과 대조하고 재계산 및 중복 제출을 확인한다.
3. `git diff handoff/resume...handoff/platform-local` 및 `git diff handoff/resume...handoff/tutorial-id-local`로 분기 이후 로컬 변경을 확인한다. 현재 기준과 파일을 직접 비교하려면 각 명령의 `...`을 공백으로 바꾼다. 별도 작업 브랜치에서 누락 변경을 선택하고 해당 여정·가입·랭킹 테스트를 다시 실행한다.
4. 환경별 공식 규칙 버전과 배포 커밋을 읽기 전용으로 대조한다. 새 배포와 운영 변경은 별도 작업이다.
