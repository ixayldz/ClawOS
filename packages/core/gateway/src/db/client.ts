import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import Database from "better-sqlite3";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import type { AppConfig } from "../types.js";

export interface DatabaseClient {
  dialect: "sqlite" | "postgresql";
  db: unknown;
  close: () => Promise<void>;
}

export function createDatabaseClient(config: AppConfig): DatabaseClient {
  if (config.dbDialect === "postgresql") {
    if (!config.databaseUrl) {
      throw new Error("DATABASE_URL is required when DB_DIALECT=postgresql");
    }

    const sql = postgres(config.databaseUrl, {
      max: 1,
      onnotice: () => {}
    });
    const db = drizzlePostgres(sql);
    return {
      dialect: "postgresql",
      db,
      close: async () => {
        await sql.end({ timeout: 5 });
      }
    };
  }

  mkdirSync(dirname(config.sqliteFile), { recursive: true });
  const sqlite = new Database(config.sqliteFile);
  const db = drizzleSqlite(sqlite);

  return {
    dialect: "sqlite",
    db,
    close: async () => {
      sqlite.close();
    }
  };
}
