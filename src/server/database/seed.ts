import type { DataSource } from "typeorm";
import { sourceDefinitions } from "../ingestion/adapters";
import { defaultPolicy } from "../classification/policy";
import { one, uid, write } from "./queries";

export async function initializePlatform(db: DataSource): Promise<void> {
  await write(db, async (manager) => {
    for (const source of sourceDefinitions) {
      await manager.query(
        "INSERT OR IGNORE INTO sources(id,key,name,official_base_url,country_code) VALUES(?,?,?,?,?)",
        [uid(), source.key, source.name, source.host, "ZZ"],
      );
    }
    if (
      !(await one(manager, "SELECT id FROM classification_policies LIMIT 1"))
    ) {
      await manager.query(
        "INSERT INTO classification_policies(id,version,name,definition_json) VALUES(?,1,?,?)",
        [uid(), "Software services baseline", JSON.stringify(defaultPolicy)],
      );
    }
    for (const category of defaultPolicy.categories) {
      await manager.query(
        "INSERT OR IGNORE INTO categories(id,slug,name) VALUES(?,?,?)",
        [uid(), category.slug, category.name],
      );
    }
  });
}
