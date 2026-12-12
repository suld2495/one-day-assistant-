import * as sqlite from "./local-database";
import * as postgres from "./postgres-database";

export function plannerStore() {
  return process.env.HARUFLOW_DATABASE_URL_FILE || process.env.HARUFLOW_DATABASE_URL
    ? postgres
    : sqlite;
}
