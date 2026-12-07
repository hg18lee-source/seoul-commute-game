#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
data="${COMMUTE_N8N_HOME:-$HOME/.local/share/commute-n8n}"
mkdir -p -- "$data"
# n8n 2.50 requires Node 24; keep the game's Node 22 runtime independent.
if [[ "${1:-}" == install || "${1:-}" == n8n ]]; then
  if [[ "$(node -p 'Number(process.versions.node.split(".")[0])')" -lt 24 ]]; then
    if [[ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]]; then
      source "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
      nvm use 24 >/dev/null
    else
      printf 'n8n 설치·실행에는 Node.js 24 이상이 필요합니다. 게임은 Node.js 22를 유지하세요.\n' >&2
      exit 2
    fi
  fi
fi
case "${1:-}" in
  install)
    if [[ ! "${2:-}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      printf '사용법: %s install <검토한-n8n-버전>\n' "$0" >&2
      exit 2
    fi
    npm install --prefix "$data" --save-exact "n8n@$2"
    ;;
  n8n)
    export N8N_USER_FOLDER="$data" N8N_LISTEN_ADDRESS=127.0.0.1 N8N_HOST=localhost
    export N8N_PORT=5678 GENERIC_TIMEZONE=Asia/Seoul TZ=Asia/Seoul
    export N8N_DIAGNOSTICS_ENABLED=false
    exec "$data/node_modules/.bin/n8n" start
    ;;
  runner)
    test -f "$data/runner.env"
    test "$(stat -c %a -- "$data/runner.env")" = 600
    export COMMUTE_AUTOMATION_STATE="${COMMUTE_AUTOMATION_STATE:-$data/runner.sqlite}"
    exec flock -n "$data/runner.lock" node --env-file="$data/runner.env" "$here/runner.mjs"
    ;;
  test-sheets|test-discord)
    test "$(stat -c %a -- "$data/runner.env")" = 600
    exec node --env-file="$data/runner.env" --input-type=module -e '
      if (process.env.COMMUTE_EXTERNAL_WRITES !== "smoke") process.exit(2);
      const route = process.argv[1] === "test-sheets" ? "sheets" : "discord";
      try {
        const response = await fetch("http://127.0.0.1:5680/test/" + route, {
          method:"POST", headers:{Authorization:"Bearer " + process.env.COMMUTE_RUNNER_TOKEN},
          signal:AbortSignal.timeout(45000),
        });
        if (!response.ok) throw new Error();
        console.log("테스트 쓰기 확인");
      } catch {
        console.error("테스트 결과를 확인하지 못했습니다. 대상 화면을 확인한 후 재실행하세요.");
        process.exitCode = 1;
      }' "$1"
    ;;
  *)
    printf '사용법: %s {install <버전>|n8n|runner|test-sheets|test-discord}\n' "$0" >&2
    exit 2
    ;;
esac
