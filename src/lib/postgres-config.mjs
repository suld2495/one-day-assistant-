import { readFileSync } from "node:fs";

export function postgresUrl() {
  const file = process.env.HARUFLOW_DATABASE_URL_FILE;
  const url = (
    file ? readFileSync(file, "utf8") : process.env.HARUFLOW_DATABASE_URL
  )?.trim();
  if (!url || !/^postgres(?:ql)?:\/\//.test(url)) {
    throw new Error("Configure a PostgreSQL URL for HaruFlow.");
  }
  return url;
}
