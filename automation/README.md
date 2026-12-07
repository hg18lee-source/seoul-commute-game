# 출근 게임 자동 점검 운영

관리자 **자동 점검**의 수동·예약 점검은 서울 기준 오늘과 어제의 공식 완주 원본을 마지막 성공 집계와 비교한다. 5분 이상 지속된 날짜별 불일치는 해소까지 추적한다. 서버 오류 카드의 조회 기간은 최근 15분이다. 공식 기록과 저장된 집계 결과는 읽기 전용으로 조회한다.

일일 보고는 운영 DB에서 집계 수치만 가져온다. 오류 로그 보관 기간에 온전히 포함되는 지난 서울 날짜를 요청할 수 있다. 완주가 없는 코스의 건수는 0이고 최단 기록은 빈칸이다. 보고 시트의 열 순서는 다음과 같다.

    key | date | updatedAt | totalCount | course | courseCount | fastestTenths | serverErrors | basis | rules | zone

## WSL 설치와 인증

기존 n8n 설치가 있으면 실행 위치와 관리 화면에서 사용자 폴더, 워크플로, Credentials를 먼저 확인한다. 기존 인스턴스의 저장소와 설정을 보존한다. 새 설치가 필요한 경우 다음 명령으로 별도 로컬 환경을 만든다.

n8n 2.50.7은 Node.js 24 이상이 필요하다. nvm에서 `nvm install 24`로 별도 설치한다. `local.sh`의 install/n8n 명령은 필요하면 nvm의 Node 24를 선택한다. 게임 검증·배포는 계속 Node 22를 사용하며 기본 Node 버전을 변경할 필요는 없다.

~~~bash
cd '/mnt/c/Users/통신운용/Desktop/AWS프로젝트/seoul-commute-github-handoff'
bash automation/local.sh install "$(npm view n8n version --fetch-retries=0)"
install -d -m 700 "$HOME/.local/share/commute-n8n"
test -e "$HOME/.local/share/commute-n8n/runner.env" ||
  install -m 600 automation/.env.example "$HOME/.local/share/commute-n8n/runner.env"
~~~

[게임 서버 환경 변수](../online-game/.env.example)와 [로컬 러너 환경 변수](.env.example)를 확인하고 보안 저장소에 값을 설정한다. 게임 점검 토큰과 일일 보고 토큰은 독립된 랜덤 값으로 만들고 Preview에는 별도 값을 쓴다. 러너 설정 파일과 Google 서비스 계정 JSON은 WSL의 사용자 전용 경로에 보관한다.

1. 지정된 Google 계정으로 [Google Cloud Console](https://console.cloud.google.com/)에 로그인한다. 지정한 프로젝트에 Sheets API를 켜고 지정한 서비스 계정을 구성한다. 승인된 스프레드시트만 그 계정에 편집자로 공유한다. 지정한 탭에 위 헤더를 준비한다.
2. 지정된 Discord 계정으로 [Discord Developer Portal](https://discord.com/developers/applications)에 로그인한다. 지정한 서버·채널에만 봇을 연결하고 보기 및 메시지 전송 권한을 부여한다. Discord 봇 토큰과 채널 ID는 러너 설정 파일에 저장한다.
3. WSL의 두 터미널에서 각각 **bash automation/local.sh n8n**, **bash automation/local.sh runner**를 실행한다. 두 프로세스는 각각 루프백 포트 5678, 5680를 사용한다. n8n의 기존 로그인이나 새 설치의 관리자 등록은 [로컬 n8n 관리 화면](http://localhost:5678/)에서 진행한다.
4. [일일 보고 워크플로](report.workflow.json)와 [Discord 점검 워크플로](check.workflow.json)를 각각 가져온다. HTTP Request 노드에 **Header Auth** 자격 증명을 연결한다. 이름에는 **Authorization**, 값에는 **Bearer** 공백 뒤에 전용 **COMMUTE_RUNNER_TOKEN** 값을 넣는다. 워크플로의 호출을 받은 루프백 러너가 원본 조회, 필드 검증, 외부 전송과 결과 기록을 수행한다. 가져온 워크플로는 비활성 상태다.

PC·WSL이 종료되면 n8n 일정과 알림이 중단된다. Vercel 게임 제공은 WSL과 별개다.

## 외부 쓰기 승인

대상 스프레드시트 제목과 탭, Discord 서버와 채널을 지정하고 아래 일회성 쓰기에 각각 승인한 뒤 진행한다.

- Sheets 테스트 행은 **monitor-smoke|v1**, **2000-01-01**, 빈칸, **0**, **TEST**, **0**, 빈칸, **0**, **synthetic-test**, **smoke-v1**, **Asia/Seoul** 순서다. 입력한 값은 합성 검증 데이터다.
- Discord 테스트 메시지는 **[자동 점검 연결 테스트] 테스트 메시지입니다. 실제 장애나 복구를 의미하지 않습니다.** 이다.

러너 설정에서 **COMMUTE_EXTERNAL_WRITES=smoke**로 바꾸고 재시작한다. 승인한 대상의 명령만 실행한 후 실제 대상 화면에서 확인한다.

~~~bash
bash automation/local.sh test-sheets
bash automation/local.sh test-discord
~~~

초기 운영 일정은 **매일 00:10 서울 시간에 전날 Sheets 보고**, **2분마다 점검하고 새 문제와 복구 시에만 Discord 전송**이다. 대상과 일정에 별도 승인이 있으면 **COMMUTE_EXTERNAL_WRITES=approved**로 바꾸고 러너를 재시작한 뒤 두 워크플로를 게시한다. 예약 점검, 최근 Sheets 보고와 해당 채널의 Discord 쓰기 검증이 확인되면 관리자에 활성으로 표시한다.

## 장애와 중지

- 발송을 중지하려면 두 워크플로를 게시 해제하고 러너를 중지한다. 게임에서 **COMMUTE_MONITOR_MODE=disabled**인 배포를 적용하면 자동화 API를 비활성화한다. 관리자 메뉴에서의 수동 조회와 점검은 계속 제공한다.
- Google 서비스 계정의 시트 공유 권한과 키, Discord 봇의 채널 권한과 토큰, n8n Header Auth 자격 증명과 게임의 전용 토큰을 각각 해제할 수 있다.
- WSL 재시작 후 같은 SQLite 파일을 유지한다. 다른 대상은 새 **COMMUTE_N8N_HOME**과 상태를 사용한다. Sheets 재실행은 날짜·코스·규칙 키의 기존 행을 갱신한다. n8n에서 일일 워크플로를 수동 실행하면 기본으로 전날을 다시 보고한다. 지난 다른 날짜는 보고 워크플로의 루프백 URL에 날짜 파라미터를 지정한다.
- Discord 장애는 예약 점검 두 회차 연속 실패 후 감지한다. 게임 API가 돌아오면 SQLite 대기열의 장애·복구 이력을 동기화한다. 외부 쓰기는 작업당 최대 3회 시도한다. Discord에서 쓰기를 수락한 뒤 응답이 유실되고 재시도가 nonce 중복 제거 시간보다 늦으면 메시지가 중복될 수 있다. [Discord Create Message](https://discord.com/developers/docs/resources/message#create-message)
- Sheets는 재시도 전에 첫 열 키를 조회한다. 응답을 잃은 쓰기가 재조회 뒤 늦게 반영되거나 다른 작성자가 동시에 행을 수정하면 중복될 수 있다. 중복 키가 확인되면 쓰기를 멈춘다. [Google Sheets 값 쓰기](https://developers.google.com/workspace/sheets/api/guides/values)

## 일반 WSL에서 GitHub·Vercel 재개

아래 명령은 같은 저장소의 기존 검증 도구를 사용한다. Vercel CLI는 기존 프로젝트 **htsq/seoul-commute-online**의 연결 파일을 **VERCEL_LINK_FILE**로 지정한다. Preview와 Production의 기존 자격 증명은 권한 600인 별도 WSL 환경 파일에 보관한다. DB는 서로 다른 인스턴스 또는 브랜치를 사용한다.

~~~bash
cd '/mnt/c/Users/통신운용/Desktop/AWS프로젝트/seoul-commute-github-handoff'
set -e
git status -sb
git ls-remote --exit-code origin refs/heads/handoff/resume
git fetch --no-tags origin handoff/resume
git merge-base --is-ancestor FETCH_HEAD HEAD
git diff --check
bash tutorial/run-local.sh --test
node --test automation/runner.test.mjs online-game/test/browser/monitor.test.mjs tutorial/tests/*.test.mjs
bash tutorial/run-local.sh --browser
git add -- .github/workflows/commute-check.yml automation/.env.example automation/README.md automation/*.workflow.json automation/local.sh automation/runner.mjs automation/runner.test.mjs online-game/.env.example online-game/dist/admin-monitor.js online-game/dist/admin-ui.js online-game/dist/online.css online-game/migrations/004_monitor.sql online-game/scripts/build.mjs online-game/server/admin-page.mjs online-game/server/app.mjs online-game/server/audit.mjs online-game/server/monitor.mjs online-game/test/browser/monitor.test.mjs online-game/test/integration.test.mjs scripts/release/migrate-monitor.sh
git diff --cached --check
git diff --cached --stat
git commit -m 'Add operations monitoring and n8n workflows'
git push origin HEAD:refs/heads/handoff/resume
test "$(git ls-remote --exit-code origin refs/heads/handoff/resume | cut -f1)" = "$(git rev-parse HEAD)"
~~~

Vercel 프로젝트에서 새 토큰 값을 각 환경에 별도로 추가한다. 현재 Production의 배포 ID와 커밋을 먼저 조회하고 기록한 다음 Preview를 적용한다. 아래 명령의 환경 파일 경로는 실제 두 비공개 파일로 지정한다.

~~~bash
set -e
export RELEASE_SOURCE_REPO="$PWD" RELEASE_RECEIPT_DIR="$PWD/.release/monitor"
mkdir -p "$RELEASE_RECEIPT_DIR"
vercel inspect https://seoul-commute-online.vercel.app --scope htsq --json > "$RELEASE_RECEIPT_DIR/previous-alias.json"
previous_id=$(node -p 'const d=require(process.argv[1]); (d.deployment ?? d).id' "$RELEASE_RECEIPT_DIR/previous-alias.json")
vercel api "/v13/deployments/$previous_id?withGitRepoInfo=true" --scope htsq --raw > "$RELEASE_RECEIPT_DIR/previous-production.json"
node -e 'const d=require(process.argv[1]);const sha=d.meta?.sourceCommit ?? d.meta?.githubCommitSha ?? d.gitSource?.sha;if(d.target!=="production" || !/^[0-9a-f]{40}$/.test(sha??""))process.exit(1);console.log(d.id,sha)' "$RELEASE_RECEIPT_DIR/previous-production.json"
bash scripts/release/migrate-monitor.sh preview /안전한/경로/preview.env /안전한/경로/production.env
bash scripts/release/vercel-release.sh preview handoff/resume "$(git rev-parse HEAD)"
~~~

Preview 관리자 로그인 후 새 탭과 권한·수동 점검·기존 집계, 브라우저 회귀를 격리 DB에서 확인한 뒤 운영에 적용한다.

~~~bash
set -e
bash scripts/release/migrate-monitor.sh production /안전한/경로/preview.env /안전한/경로/production.env
bash scripts/release/vercel-release.sh production handoff/resume "$(git rev-parse HEAD)"
vercel inspect https://seoul-commute-online.vercel.app --scope htsq
curl --fail --silent --show-error https://seoul-commute-online.vercel.app/admin-monitor.js | cmp - online-game/dist/admin-monitor.js
~~~

마지막으로 운영 관리자 계정으로 자동 점검 탭을 확인한다. 앱 롤백이 필요하면 저장한 Production ID로 **vercel rollback dpl_기록한ID --scope htsq**를 실행하고 별칭을 다시 확인한다. 004의 테이블과 인덱스는 앱 롤백 후에도 보존한다.

## 오늘 중간 보고서

`report-today.workflow.json`은 2분마다 `/report-today`를 실행한다. 오늘의 공식 완주를 같은 날짜·코스·규칙 키에 갱신하며 L열 `status`는 `in-progress`이다. 기존 00:10 전날 보고서는 `final`로 같은 행을 마감한다. 미래 날짜는 거부한다. 기존 A:K 열은 유지한다. 초기 헤더 마지막에 `status`를 추가한다. 게임 플레이의 개인 정보나 비밀번호는 전송하지 않는다. WSL이 종료되면 예약 갱신이 중단된다.

## 한글 보고서와 관리자 전송 상태

시트 A열 `key`와 날짜·코스·규칙별 갱신 키는 유지한다. B:L 헤더는 날짜, 갱신 시각(서울), 전체 완주 수, 교통수단, 코스 완주 수, 최단 시간(초), 서버 오류 수, 집계 기준, 공식 규칙, 시간대, 상태다. 표시 값은 서울 시각·한글 교통수단·초 단위 기록·집계 중/마감으로 보낸다. 관리자 자동 점검의 운영 보고서 카드에서는 마지막 전송 성공과 최근 결과를 별도 조회한다. 최근 결과가 실패하면 전송 실패, 성공 없이 5분이 지나면 갱신 지연이다. 보고서 전송 성공은 게임 자체의 종합 점검 활성과 별개다.
