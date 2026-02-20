import { defineConfig } from "drizzle-kit";

const dialect = process.env.DB_DIALECT === "postgresql" ? "postgresql" : "sqlite";

const config =
  dialect === "postgresql"
    ? defineConfig({
        dialect: "postgresql",
        schema: "./src/db/schema.postgres.ts",
        out: "./src/db/migrations/postgres",
        dbCredentials: {
          url: process.env.DATABASE_URL ?? "postgresql://clawos:clawos@localhost:5432/clawos"
        }
      })
    : defineConfig({
        dialect: "sqlite",
        schema: "./src/db/schema.sqlite.ts",
        out: "./src/db/migrations/sqlite",
        dbCredentials: {
          url: process.env.SQLITE_FILE ?? "./data/clawos.db"
        }
      });

export default config;
