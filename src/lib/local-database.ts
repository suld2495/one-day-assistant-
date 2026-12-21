import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { focusPreferencesSchema, type FocusPreferences } from "./focus";
import { schema, emptyPlanner, type Data } from "./model";
import { type LegacyPlanner, type Snapshot } from "./planner-data";
import { legacyArchive, mergeLegacyPlanner } from "./planner-import";

let connection: DatabaseSync | undefined;

function transaction<T>(db: DatabaseSync, work: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function database() {
  if (connection) return connection;
  const directory = resolve(process.env.HARUFLOW_DATA_DIR || ".haruflow");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, "planner.sqlite");
  closeSync(openSync(file, "a", 0o600));
  const db = new DatabaseSync(file);
  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS planner (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        revision INTEGER NOT NULL,
        data TEXT NOT NULL CHECK (json_valid(data))
      );
      CREATE TABLE IF NOT EXISTS focus_preferences (
        block_id TEXT NOT NULL,
        run_started_at INTEGER NOT NULL,
        preferences TEXT NOT NULL CHECK (json_valid(preferences)),
        PRIMARY KEY (block_id, run_started_at)
      );
      CREATE TABLE IF NOT EXISTS legacy_imports (
        fingerprint TEXT PRIMARY KEY,
        payload TEXT NOT NULL CHECK (json_valid(payload))
      );
    `);
    transaction(db, () => migrateRhythmFiles(db, directory));
  } catch (error) {
    db.close();
    throw error;
  }
  connection = db;
  return db;
}

function insertRhythm(
  db: DatabaseSync,
  id: string,
  start: number,
  value: FocusPreferences,
) {
  return (
    db
      .prepare("INSERT OR IGNORE INTO focus_preferences VALUES (?, ?, ?)")
      .run(id, start, JSON.stringify(value)).changes > 0
  );
}

function migrateRhythmFiles(db: DatabaseSync, directory: string) {
  if (db.prepare("PRAGMA user_version").get()?.user_version !== 0) return;
  const legacy = join(directory, "focus");
  const entries = existsSync(legacy)
    ? readdirSync(legacy, { withFileTypes: true })
    : [];
  for (const entry of entries) {
    const match = /^([0-9a-f-]{36})-(-?\d+)\.json$/i.exec(entry.name);
    if (!match || !entry.isFile()) continue;
    const raw = readFileSync(join(legacy, entry.name), "utf8");
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      continue;
    }
    const parsed = focusPreferencesSchema.safeParse(input);
    const start = Number(match[2]);
    if (parsed.success && Number.isSafeInteger(start))
      insertRhythm(db, match[1], start, parsed.data);
  }
  db.exec("PRAGMA user_version = 1");
}

function readSnapshot(db: DatabaseSync): Snapshot | null {
  const row = db
    .prepare("SELECT data, revision FROM planner WHERE id = 1")
    .get();
  return row
    ? {
        data: schema.parse(JSON.parse(String(row.data))),
        revision: Number(row.revision),
      }
    : null;
}

function insertSnapshot(db: DatabaseSync, data: Data, revision: number) {
  db.prepare(
    `INSERT INTO planner VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, data = excluded.data`,
  ).run(revision, JSON.stringify(data));
  return { data, revision };
}

export function readPlanner(): Snapshot {
  const db = database();
  return (
    readSnapshot(db) ??
    transaction(
      db,
      () => readSnapshot(db) ?? insertSnapshot(db, emptyPlanner(), 0),
    )
  );
}

export function writePlanner(revision: number, data: Data) {
  const result = database()
    .prepare(
      "UPDATE planner SET data = ?, revision = revision + 1 WHERE id = 1 AND revision = ?",
    )
    .run(JSON.stringify(data), revision);
  return result.changes === 0 ? null : { data, revision: revision + 1 };
}

export function importPlanner(legacy: LegacyPlanner) {
  const db = database();
  const { payload, fingerprint } = legacyArchive(legacy);
  return transaction(db, () => {
    const prior = readSnapshot(db);
    const archive = db
      .prepare("INSERT OR IGNORE INTO legacy_imports VALUES (?, ?)")
      .run(fingerprint, payload);
    if (archive.changes === 0 && prior) return prior;

    const { snapshot, rhythms } = mergeLegacyPlanner(legacy, prior);
    for (const { id, start, value } of rhythms)
      insertRhythm(db, id, start, value);
    return insertSnapshot(db, snapshot.data, snapshot.revision);
  });
}

export function readRhythm(id: string, start: number) {
  const row = database()
    .prepare(
      "SELECT preferences FROM focus_preferences WHERE block_id = ? AND run_started_at = ?",
    )
    .get(id, start);
  return row
    ? focusPreferencesSchema.parse(JSON.parse(String(row.preferences)))
    : null;
}

export function writeRhythm(
  id: string,
  start: number,
  value: FocusPreferences,
  onlyIfMissing: boolean,
) {
  const db = database();
  if (onlyIfMissing) return insertRhythm(db, id, start, value);
  db.prepare(
    `INSERT INTO focus_preferences VALUES (?, ?, ?)
     ON CONFLICT(block_id, run_started_at) DO UPDATE SET preferences = excluded.preferences`,
  ).run(id, start, JSON.stringify(value));
  return true;
}
