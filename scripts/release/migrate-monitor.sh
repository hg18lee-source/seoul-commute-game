#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
if [[ "$#" != 3 || ( "$1" != preview && "$1" != production ) ]]; then
  printf '사용법: %s {preview|production} <Preview env> <Production env>\n' "$0" >&2
  exit 2
fi
for file in "$2" "$3"; do
  [[ -f "$file" && "$(stat -c %a -- "$file")" == 600 ]] ||
    { printf '각 환경에 파일 권한 600인 별도 설정 파일이 필요합니다.\n' >&2; exit 2; }
done
node --input-type=module - "$2" "$3" <<'JS'
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
try {
  const pair = process.argv.slice(2).map(path => parseEnv(readFileSync(path,'utf8')));
  const identity = value => {
    const url = new URL(value);
    if (!['postgres:','postgresql:'].includes(url.protocol) || !url.pathname.slice(1)) throw new Error();
    return [url.hostname.replace('-pooler.','.'),url.port || '5432',url.pathname].join('/');
  };
  const [preview,production] = pair.map(env => [env.DATABASE_URL,env.DIRECT_DATABASE_URL].filter(Boolean).map(identity));
  if (!preview.length || !production.length || preview.some(db => production.includes(db))) throw new Error();
} catch {
  console.error('Preview와 Production의 PostgreSQL 연결 대상을 확인하세요.');
  process.exit(1);
}
JS
selected="$2"
if [[ "$1" == production ]]; then
  receipt="${RELEASE_RECEIPT_DIR:-$PWD/.release/monitor}/preview.txt"
  [[ -f "$receipt" ]] || { printf 'Preview 배포 기록이 필요합니다.\n' >&2; exit 1; }
  mapfile -t preview < "$receipt"
  [[ "${preview[1]:-}" == "$(git rev-parse HEAD)" ]] || { printf 'Preview SHA가 다릅니다.\n' >&2; exit 1; }
  selected="$3"
fi
env -i PATH="$PATH" node --env-file="$selected" online-game/scripts/migrate.mjs
