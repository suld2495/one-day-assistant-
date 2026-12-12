import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { Client } from "pg";
import { postgresUrl } from "../src/lib/postgres-config.mjs";

const directory = new URL("../db/migrations/", import.meta.url);
const hash = (value) => createHash("sha256").update(value).digest("hex");

function readSqlite(path) {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    database.exec("BEGIN");
    if (database.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") {
      throw new Error("SQLite 무결성 검사에 실패했습니다.");
    }
    return {
      planner: database.prepare("SELECT id, revision, data FROM planner ORDER BY id").all(),
      rhythms: database.prepare("SELECT block_id, run_started_at, preferences FROM focus_preferences ORDER BY block_id, run_started_at").all(),
      archives: database.prepare("SELECT fingerprint, payload FROM legacy_imports ORDER BY fingerprint").all(),
    };
  } finally {
    database.close();
  }
}

async function importSqlite(client, path) {
  const source = readSqlite(path);
  const fingerprint = hash(JSON.stringify(source));
  const prior = await client.query("SELECT fingerprint FROM haruflow.sqlite_import WHERE id = 1");
  if (prior.rows[0]) {
    if (prior.rows[0].fingerprint !== fingerprint) {
      throw new Error("이전 시도 이후 SQLite 데이터가 바뀌었습니다. 두 DB의 기록을 보존하려면 데이터를 확인한 후 다시 배포해 주세요.");
    }
    return false;
  }

  await client.query("LOCK TABLE haruflow.planner, haruflow.focus_preferences, haruflow.legacy_imports IN ACCESS EXCLUSIVE MODE");
  const check = await client.query(`SELECT
    EXISTS (SELECT 1 FROM haruflow.planner) OR
    EXISTS (SELECT 1 FROM haruflow.focus_preferences) OR
    EXISTS (SELECT 1 FROM haruflow.legacy_imports) AS occupied`);
  if (check.rows[0].occupied) {
    throw new Error("PostgreSQL에 데이터가 이미 있습니다. SQLite 이전에는 비어 있는 전용 DB가 필요합니다.");
  }

  for (const { id, revision, data } of source.planner) {
    await client.query("INSERT INTO haruflow.planner (id, revision, data) VALUES ($1, $2, $3)", [id, revision, data]);
  }
  for (const { block_id, run_started_at, preferences } of source.rhythms) {
    await client.query("INSERT INTO haruflow.focus_preferences (block_id, run_started_at, preferences) VALUES ($1, $2, $3)", [block_id, run_started_at, preferences]);
  }
  for (const { fingerprint, payload } of source.archives) {
    await client.query("INSERT INTO haruflow.legacy_imports (fingerprint, payload) VALUES ($1, $2)", [fingerprint, payload]);
  }
  await client.query("INSERT INTO haruflow.sqlite_import (id, fingerprint) VALUES (1, $1)", [fingerprint]);
  return true;
}

async function migrate() {
  const { values } = parseArgs({ options: { "from-sqlite": { type: "string" }, "require-existing": { type: "boolean" } } });
  const files = (await readdir(directory)).filter((file) => /^\d{4}_[a-z0-9_]+\.sql$/.test(file)).sort();
  const migrations = await Promise.all(files.map(async (id) => {
    const sql = await readFile(new URL(id, directory), "utf8");
    return { id, sql, checksum: hash(sql) };
  }));
  if (!migrations.length) throw new Error("PostgreSQL 마이그레이션 파일이 없습니다.");

  const client = new Client({ connectionString: postgresUrl(), connectionTimeoutMillis: 5000 });
  const applied = [];
  let imported = false;
  try {
    await client.connect();
    await client.query("BEGIN");
    try {
      await client.query("SET LOCAL lock_timeout = '10s'");
      await client.query("SELECT pg_advisory_xact_lock(1284926129)");
      await client.query(`CREATE SCHEMA IF NOT EXISTS haruflow;
        CREATE TABLE IF NOT EXISTS haruflow.schema_migrations (
          id text PRIMARY KEY,
          checksum text NOT NULL
        )`);
      const { rows } = await client.query("SELECT id, checksum FROM haruflow.schema_migrations ORDER BY id");
      for (const [index, row] of rows.entries()) {
        const migration = migrations[index];
        if (migration?.id !== row.id || migration.checksum !== row.checksum) {
          throw new Error(`이미 적용된 마이그레이션과 파일이 일치하지 않습니다 (${row.id}).`);
        }
      }
      for (const { id, sql, checksum } of migrations.slice(rows.length)) {
        await client.query(sql);
        await client.query("INSERT INTO haruflow.schema_migrations (id, checksum) VALUES ($1, $2)", [id, checksum]);
        applied.push(id);
      }
      if (values["from-sqlite"]) imported = await importSqlite(client, values["from-sqlite"]);
      if (values["require-existing"]) {
        const result = await client.query("SELECT 1 FROM haruflow.planner WHERE id = 1");
        if (!result.rowCount) throw new Error("기존 운영 데이터를 찾지 못했습니다. 맥미니의 PostgreSQL 연결을 확인해 주세요.");
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    await client.end();
  }
  console.log(applied.length ? `PostgreSQL 마이그레이션 적용 · ${applied.join(", ")}` : "PostgreSQL 스키마 최신 상태");
  if (imported) console.log("기존 SQLite 데이터를 PostgreSQL로 이전했습니다.");
}

migrate().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
