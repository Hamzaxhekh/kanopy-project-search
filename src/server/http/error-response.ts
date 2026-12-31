import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import type { ApiErrorResponse } from "@/types/api";
import { logger } from "../logger";

export function serviceUnavailable(
  event: string,
): NextResponse<ApiErrorResponse> {
  const requestId = randomUUID();
  logger.error(event, { requestId });

  return NextResponse.json<ApiErrorResponse>(
    {
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "Service temporarily unavailable. Try again later.",
        requestId,
      },
    },
    {
      status: 503,
      headers: { "Cache-Control": "no-store", "X-Request-Id": requestId },
    },
  );
}
