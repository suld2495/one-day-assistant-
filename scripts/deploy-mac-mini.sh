#!/bin/bash
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."
target_file=.haruflow/deploy-target
target=${1:-${HARUFLOW_MAC_MINI:-}}
if [[ -z "$target" && -f "$target_file" ]]; then
  read -r target < "$target_file"
fi
if [[ $# -gt 1 || ! "$target" =~ ^([a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]]; then
  echo '사용법: npm run deploy:mac-mini -- 계정@맥미니.local (또는 SSH 별칭)' >&2
  exit 2
fi

database_state=$(ssh "$target" 'root="$HOME/Library/Application Support/HaruFlow"; if [ -f "$root/postgres-ready" ] || [ -f "$root/data/planner.sqlite" ]; then echo existing; else echo empty; fi')
case "$database_state" in
  existing|empty) ;;
  *) echo '맥미니의 데이터베이스 상태를 확인할 수 없습니다.' >&2; exit 1 ;;
esac

staging=$(mktemp -d "${TMPDIR:-/tmp}/haruflow-upload.XXXXXX")
trap 'rm -rf "$staging"' EXIT
files=(package.json package-lock.json next.config.mjs postcss.config.mjs tailwind.config.js tsconfig.json src public db/migrations scripts/install-mac-mini-release.sh scripts/migrate-postgres.mjs)
local_database=${HARUFLOW_DATA_DIR:-.haruflow}/planner.sqlite

if [[ "$database_state" == empty && -f "$local_database" ]]; then
  echo '첫 배포에 사용할 SQLite 스냅샷을 생성합니다.'
  node --input-type=module - "$local_database" "$staging/initial-planner.sqlite" <<'JS'
import { backup, DatabaseSync } from 'node:sqlite';
const [source, destination] = process.argv.slice(2);
const database = new DatabaseSync(source, { readOnly: true });
try {
  await backup(database, destination);
} finally {
  database.close();
}
const snapshot = new DatabaseSync(destination, { readOnly: true });
try {
  if (snapshot.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') {
    throw new Error('SQLite 스냅샷 무결성 검사 실패');
  }
} finally {
  snapshot.close();
}
JS
  files+=(-C "$staging" initial-planner.sqlite)
fi

COPYFILE_DISABLE=1 tar -czf "$staging/release.tar.gz" "${files[@]}"
remote_command=$(cat <<'REMOTE'
set -euo pipefail
umask 077
root="$HOME/Library/Application Support/HaruFlow"
mkdir -p "$root"
incoming=$(mktemp -d "$root/.incoming.XXXXXX")
trap "rm -rf \"\$incoming\"" EXIT
tar -xzf - -C "$incoming"
bash "$incoming/scripts/install-mac-mini-release.sh" "$incoming" "$root" "$HOME/Library/LaunchAgents"
REMOTE
)
ssh "$target" "/bin/bash -c '$remote_command'" < "$staging/release.tar.gz"

mkdir -p .haruflow
printf '%s\n' "$target" > "$target_file"
