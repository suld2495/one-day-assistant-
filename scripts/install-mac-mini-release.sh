#!/bin/bash
set -euo pipefail
umask 077

incoming=$1
root=$2
agents=$3
label=com.haruflow.app
domain=gui/$(id -u)
service=$domain/$label
plist=$agents/$label.plist
data=$root/data
database_url_file=$root/postgres-url
postgres_ready=$root/postgres-ready
port=3001
url=http://127.0.0.1:$port

if ! launchctl print "$domain" >/dev/null 2>&1; then
  echo '맥미니에서 배포 계정으로 macOS에 로그인한 뒤 실행해 주세요.' >&2
  exit 1
fi
if [[ ! -s "$database_url_file" ]]; then
  echo "맥미니의 PostgreSQL 접속 URL을 $database_url_file 파일에 저장해 주세요." >&2
  exit 1
fi

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  set +u
  source "$HOME/.nvm/nvm.sh"
  set -u
fi
if ! node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 22 || (major === 22 && minor < 13)) process.exit(1); require("node:sqlite")' >/dev/null 2>&1 || ! command -v npm >/dev/null; then
  echo '맥미니에 npm이 포함된 Node.js 22.13 이상이 필요합니다.' >&2
  exit 1
fi
node_path=$(node -p 'process.execPath')

mkdir -p "$data" "$root/releases" "$root/logs" "$agents"
lock=$root/.deploy-lock
if ! mkdir "$lock"; then
  echo '맥미니에서 다른 하루비서 배포가 진행 중입니다.' >&2
  exit 1
fi

release=
activation_started=false
previous_plist=$incoming/previous.plist
next_plist=$agents/.$label.new.plist

cleanup() {
  status=$?
  trap - EXIT
  set +e
  if (( status != 0 )); then
    if "$activation_started"; then
      launchctl bootout "$service" >/dev/null 2>&1
      if [[ -f "$previous_plist" ]]; then
        if cp "$previous_plist" "$next_plist" && mv -f "$next_plist" "$plist" && launchctl bootstrap "$domain" "$plist"; then
          echo '배포에 실패해 이전 버전을 다시 시작했습니다.' >&2
        else
          echo "이전 버전을 다시 시작하지 못했습니다. $plist 및 $root/logs를 확인해 주세요." >&2
          release=
        fi
      else
        rm -f "$plist"
      fi
    fi
    if [[ -n "$release" ]]; then rm -rf "$release"; fi
  fi
  rm -f "$next_plist"
  rmdir "$lock"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

cd "$incoming"
export NEXT_TELEMETRY_DISABLED=1
unset NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY HARUFLOW_DATABASE_URL
npm ci --include=dev --no-audit --no-fund
HARUFLOW_STANDALONE=1 npm run build

release=$(mktemp -d "$root/releases/release.XXXXXX")
release_id=${release##*/}
cp -R .next/standalone/. "$release/"
cp -R public "$release/"
cp -R .next/static "$release/.next/"
printf '%s' "$release_id" > "$release/public/haruflow-release.txt"

set --
if [[ -f "$postgres_ready" ]]; then
  set -- --require-existing
elif [[ -f "$data/planner.sqlite" ]]; then
  set -- --from-sqlite "$data/planner.sqlite"
elif [[ -f initial-planner.sqlite ]]; then
  set -- --from-sqlite "$incoming/initial-planner.sqlite"
fi

if [[ -f "$plist" ]]; then cp "$plist" "$previous_plist"; fi
plutil -create xml1 "$next_plist"
plutil -insert Label -string "$label" "$next_plist"
plutil -insert ProgramArguments -json '[]' "$next_plist"
plutil -insert ProgramArguments.0 -string "$node_path" "$next_plist"
plutil -insert ProgramArguments.1 -string "$release/server.js" "$next_plist"
plutil -insert WorkingDirectory -string "$release" "$next_plist"
plutil -insert EnvironmentVariables -json '{}' "$next_plist"
plutil -insert EnvironmentVariables.HOSTNAME -string 127.0.0.1 "$next_plist"
# Optional private HTTPS access. Serve terminates TLS and supplies identity.
if [[ -s "$root/serve-host" && -s "$root/serve-login" ]]; then
  plutil -insert EnvironmentVariables.HARUFLOW_SERVE_HOST -string "$(cat "$root/serve-host")" "$next_plist"
  plutil -insert EnvironmentVariables.HARUFLOW_SERVE_LOGIN -string "$(cat "$root/serve-login")" "$next_plist"
fi
plutil -insert EnvironmentVariables.PORT -string "$port" "$next_plist"
plutil -insert EnvironmentVariables.HARUFLOW_DATABASE_URL_FILE -string "$database_url_file" "$next_plist"
plutil -insert RunAtLoad -bool YES "$next_plist"
plutil -insert KeepAlive -bool YES "$next_plist"
plutil -insert StandardOutPath -string "$root/logs/server.log" "$next_plist"
plutil -insert StandardErrorPath -string "$root/logs/server.err.log" "$next_plist"
plutil -lint "$next_plist"

activation_started=true
if launchctl print "$service" >/dev/null 2>&1; then
  launchctl bootout "$service"
fi
HARUFLOW_DATABASE_URL_FILE="$database_url_file" npm run db:migrate -- "$@"
mv -f "$next_plist" "$plist"
launchctl bootstrap "$domain" "$plist"

for ((attempt = 0; attempt < 30; attempt++)); do
  if [[ $(curl -fsS --max-time 2 "$url/haruflow-release.txt" 2>/dev/null) == "$release_id" ]] &&
    curl -fsS --max-time 3 "$url/today" -o /dev/null &&
    curl -fsS --max-time 3 "$url/api/planner" -o /dev/null; then
    touch "$postgres_ready"
    echo "맥미니 배포 완료 ($release_id) · $url"
    exit 0
  fi
  sleep 1
done

echo "새 릴리스가 응답하지 않습니다. $root/logs/server.err.log를 확인해 주세요." >&2
exit 1
