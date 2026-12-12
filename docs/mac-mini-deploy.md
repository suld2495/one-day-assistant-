# 하루비서 맥미니 배포

맥북의 작업 폴더에서 `npm run deploy:mac-mini`를 실행하면 현재 소스를 맥미니에서 빌드하고 서비스를 갱신합니다. 작업 중인 파일도 포함되므로 커밋 없이 배포할 수 있습니다.

## 최초 연결

맥미니에서 배포에 사용할 계정으로 macOS에 로그인합니다. 그 계정으로 원격 로그인(SSH)이 가능하고 Node.js 22.13 이상과 npm이 설치되어 있어야 합니다.

맥미니의 PostgreSQL에서 하루비서 전용 DB를 만들고, 스키마를 생성할 수 있는 DB 계정의 접속 URL을 `~/Library/Application Support/HaruFlow/postgres-url`에 한 줄로 저장합니다. URL은 `postgresql://USERNAME@127.0.0.1:5432/haruflow` 형식이며, 암호가 있는 계정이면 URL에 추가합니다. 파일은 배포 계정만 읽을 수 있게 설정합니다.

```sh
mkdir -p "$HOME/Library/Application Support/HaruFlow"
touch "$HOME/Library/Application Support/HaruFlow/postgres-url"
chmod 600 "$HOME/Library/Application Support/HaruFlow/postgres-url"
```

맥북에서 다음 명령을 실행합니다.

```sh
npm run deploy:mac-mini -- 계정@맥미니.local
```

기존 SSH 별칭도 사용할 수 있습니다. 첫 성공 이후에는 연결 대상을 `.haruflow/deploy-target`에서 읽습니다.

```sh
npm run deploy:mac-mini
```

## 서비스와 데이터

- 첫 배포에서는 기존 맥미니 SQLite가 있으면 그 파일을, 없으면 맥북의 `.haruflow/planner.sqlite`를 PostgreSQL로 이전합니다. 일정, 할 일, 설정, 리듬, 이전에 가져온 브라우저 데이터가 함께 옮겨집니다. 맥북에서 SQLite 경로를 별도로 쓴다면 배포할 때 `HARUFLOW_DATA_DIR`을 지정합니다.
- 후속 배포는 같은 PostgreSQL 데이터를 사용합니다. 새 빌드가 끝나면 `db/migrations`의 새 SQL 파일을 순서대로 적용한 뒤 앱을 시작합니다. 이미 적용된 파일은 건너뜁니다. 스키마를 바꿀 때는 `0002_add_field.sql`처럼 다음 번호의 파일을 추가합니다.
- SQLite 이전 대상에 다른 기록이 있거나, 이전 시도 후 SQLite 원본이 바뀌었으면 배포를 멈춥니다. 각 DB의 기존 기록을 확인한 뒤 이전을 재개할 수 있습니다.
- 마이그레이션 실패 시 해당 배포에서 실행한 SQL을 되돌립니다. 앱 시작이 실패하면 이전 앱 버전을 다시 실행하며, 이미 커밋된 스키마와 데이터는 유지합니다. 스키마 변경은 직전 앱 버전과 호환되게 추가합니다.
- 맥미니의 `launchd`가 로그인할 때 앱을 시작하고, 앱이 종료되면 다시 실행합니다. 맥미니를 재부팅했다면 배포 계정으로 로그인한 다음 이용합니다. 앱 로그는 `~/Library/Application Support/HaruFlow/logs`에 있습니다.

맥미니에서는 `http://127.0.0.1:3001/today`로 접속합니다. 맥북에서는 아래 연결을 열어둔 채 `http://127.0.0.1:13001/today`에 접속하면 맥미니의 같은 DB를 사용합니다.

```sh
ssh -N -L 13001:127.0.0.1:3001 계정@맥미니.local
```

맥북에서도 PostgreSQL로 개발하려면 별도의 개발 DB에 `HARUFLOW_DATABASE_URL`을 설정하고 `npm run db:migrate` 후 `npm run dev`를 실행합니다.
