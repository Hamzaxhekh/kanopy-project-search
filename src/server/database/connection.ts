import "server-only";
import type { DataSource } from "typeorm";
import { createDataSource } from "./data-source";

interface DatabaseState {
  connection?: Promise<DataSource>;
}

const databaseGlobal = globalThis as typeof globalThis & {
  projectDatabase?: DatabaseState;
};
const state = (databaseGlobal.projectDatabase ??= {});

export function getDatabase(): Promise<DataSource> {
  state.connection ??= createDataSource()
    .initialize()
    .catch((error: unknown) => {
      state.connection = undefined;
      throw error;
    });

  return state.connection;
}
