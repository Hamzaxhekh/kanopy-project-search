import { NextResponse } from "next/server";
import { getDatabase } from "@/server/database/connection";
import { serviceUnavailable } from "@/server/http/error-response";
import type { HealthResponse } from "@/types/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const database = await getDatabase();
    await database.query("SELECT 1");
    if (await database.showMigrations())
      return serviceUnavailable("health.migrations_pending");

    return NextResponse.json<HealthResponse>(
      { status: "ok", database: "connected" },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return serviceUnavailable("health.database_check_failed");
  }
}
