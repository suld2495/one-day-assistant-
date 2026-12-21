import { Pool, type PoolClient } from "pg";
import { focusPreferencesSchema, type FocusPreferences } from "./focus";
import { schema, emptyPlanner, type Data } from "./model";
import { type LegacyPlanner, type Snapshot } from "./planner-data";
import { legacyArchive, mergeLegacyPlanner } from "./planner-import";
import { postgresUrl } from "./postgres-config.mjs";

let pool: Pool | undefined;

function database() {
  if (!pool) {
    pool = new Pool({
      connectionString: postgresUrl(),
      max: 4,
      connectionTimeoutMillis: 5000,
    });
    pool.on("error", (error) =>
      console.error("PostgreSQL idle connection closed", error.message),
    );
  }
  return pool;
}

async function createPlanner(db: Pool | PoolClient) {
  await db.query(
    "INSERT INTO haruflow.planner (id, revision, data) VALUES (1, 0, $1) ON CONFLICT (id) DO NOTHING",
    [emptyPlanner()],
  );
}

function snapshot(row: { data: unknown; revision: string }): Snapshot {
  return { data: schema.parse(row.data), revision: Number(row.revision) };
}

export async function readPlanner() {
  const db = database();
  const query = "SELECT data, revision FROM haruflow.planner WHERE id = 1";
  const result = await db.query(query);
  if (result.rows.length) return snapshot(result.rows[0]);
  await createPlanner(db);
  return snapshot((await db.query(query)).rows[0]);
}

export async function writePlanner(revision: number, data: Data) {
  const result = await database().query(
    "UPDATE haruflow.planner SET data = $1, revision = revision + 1 WHERE id = 1 AND revision = $2",
    [data, revision],
  );
  return result.rowCount ? { data, revision: revision + 1 } : null;
}

export async function importPlanner(legacy: LegacyPlanner) {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    await createPlanner(client);
    const result = await client.query(
      "SELECT data, revision FROM haruflow.planner WHERE id = 1 FOR UPDATE",
    );
    const prior = snapshot(result.rows[0]);
    const { payload, fingerprint } = legacyArchive(legacy);
    const archive = await client.query(
      "INSERT INTO haruflow.legacy_imports (fingerprint, payload) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [fingerprint, payload],
    );
    let next = prior;
    if (archive.rowCount) {
      const merged = mergeLegacyPlanner(legacy, prior);
      next = merged.snapshot;
      for (const { id, start, value } of merged.rhythms) {
        await saveRhythm(client, id, start, value, true);
      }
      await client.query(
        "UPDATE haruflow.planner SET data = $1, revision = $2 WHERE id = 1",
        [next.data, next.revision],
      );
    }
    await client.query("COMMIT");
    return next;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function readRhythm(id: string, start: number) {
  const result = await database().query(
    "SELECT preferences FROM haruflow.focus_preferences WHERE block_id = $1 AND run_started_at = $2",
    [id, start],
  );
  return result.rows.length
    ? focusPreferencesSchema.parse(result.rows[0].preferences)
    : null;
}

async function saveRhythm(
  db: Pool | PoolClient,
  id: string,
  start: number,
  value: FocusPreferences,
  onlyIfMissing: boolean,
) {
  const conflict = onlyIfMissing
    ? "NOTHING"
    : "UPDATE SET preferences = EXCLUDED.preferences";
  const result = await db.query(
    `INSERT INTO haruflow.focus_preferences (block_id, run_started_at, preferences) VALUES ($1, $2, $3)
     ON CONFLICT (block_id, run_started_at) DO ${conflict}`,
    [id, start, value],
  );
  return Boolean(result.rowCount);
}

export function writeRhythm(
  id: string,
  start: number,
  value: FocusPreferences,
  onlyIfMissing: boolean,
) {
  return saveRhythm(database(), id, start, value, onlyIfMissing);
}
