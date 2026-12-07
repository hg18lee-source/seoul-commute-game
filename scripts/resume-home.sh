#!/usr/bin/env bash
set -euo pipefail
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd -- "$root"
mode="${1:-setup}"
case "$mode" in setup|check|play|test|browser) ;; *) printf '사용법: bash scripts/resume-home.sh {setup|check|play|test|browser}\n' >&2; exit 2;; esac
command -v git >/dev/null
test "$(git branch --show-current)" = handoff/resume || { printf 'handoff/resume 브랜치를 확인하세요. 자동으로 변경하지 않습니다.\n' >&2; exit 1; }
if [[ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]]; then
  source "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  if ! nvm use 22 >/dev/null; then
    printf 'Node 22가 필요합니다. nvm install 22 후 다시 실행하세요.\n' >&2; exit 1
  fi
fi
command -v node >/dev/null || { printf 'Node.js 22와 npm을 설치하세요.\n' >&2; exit 1; }
node -e 'if(process.versions.node.split(".")[0]!=="22")process.exit(1)' || { printf 'Node.js 22가 필요합니다.\n' >&2; exit 1; }
command -v npm >/dev/null
printf '현재 커밋: '; git rev-parse HEAD
printf '다음 작업: %s/NEXT_TASK.md\n' "$root"
if [[ "$mode" == setup ]]; then
  npm --prefix online-game ci --engine-strict --no-audit --no-fund
  npm --prefix online-game run build
  printf '준비 완료. Codex에서 NEXT_TASK.md를 읽고 이어서 작업하도록 요청하세요.\n'
  exit 0
fi
command -v pg_config >/dev/null || { printf 'PostgreSQL 도구 필요: sudo apt update && sudo apt install postgresql libpq-dev\n' >&2; exit 1; }
pgbin="$(pg_config --bindir)"
for tool in initdb pg_ctl createdb; do
  test -x "$pgbin/$tool" || { printf 'PostgreSQL 서버 도구 누락: %s\n' "$tool" >&2; exit 1; }
done
case "$mode" in
  check) printf 'Node/PostgreSQL 도구 확인 완료.\n';;
  play) exec bash tutorial/run-local.sh;;
  test) bash tutorial/run-local.sh --test; node --test automation/runner.test.mjs tutorial/tests/*.test.mjs;;
  browser) exec bash tutorial/run-local.sh --browser;;
esac
