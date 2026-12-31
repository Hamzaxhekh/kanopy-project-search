import { z } from "zod";

export const safeUrl = z
  .string()
  .url()
  .max(2000)
  .refine((value) => {
    const url = new URL(value);
    return (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  }, "Only HTTP(S) source links are supported.");
const date = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString())
  .nullable();
const money = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER)
  .nullable();

export const recordSchema = z
  .object({
    externalId: z.string().trim().min(1).max(200),
    sourceUrl: safeUrl.nullable(),
    referenceNumber: z.string().max(200).nullable(),
    title: z.string().trim().min(3).max(1000),
    description: z.string().trim().min(10).max(100000),
    organization: z.string().trim().min(2).max(500),
    countryCode: z.string().length(2),
    region: z.string().max(200).nullable(),
    procurementType: z.string().max(100).nullable(),
    publishedAt: date,
    deadlineAt: date,
    publishedRaw: z.string().nullable(),
    deadlineRaw: z.string().nullable(),
    timezone: z.string().nullable(),
    budgetMinMinor: money,
    budgetMaxMinor: money,
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable(),
    budgetRaw: z.string().nullable(),
    eligibility: z.string().max(30000).nullable(),
    instructions: z.string().max(30000).nullable(),
    status: z.enum(["open", "closed", "cancelled", "awarded", "unknown"]),
    sourceUpdatedAt: date,
    attachments: z
      .array(z.object({ title: z.string().min(1).max(500), url: safeUrl }))
      .max(100),
  })
  .refine(
    (r) =>
      r.budgetMinMinor === null ||
      r.budgetMaxMinor === null ||
      r.budgetMinMinor <= r.budgetMaxMinor,
    "Invalid budget range.",
  )
  .refine(
    (r) =>
      (r.budgetMinMinor === null && r.budgetMaxMinor === null) ||
      r.currency !== null,
    "A budget needs a currency.",
  );

export type NormalizedRecord = z.infer<typeof recordSchema>;
export interface SourceBatch {
  snapshotKind: "full" | "incremental";
  complete: boolean;
  records: Array<{ raw: unknown; normalized: unknown }>;
}
export interface SourceDefinition {
  key: string;
  name: string;
  host: string;
}
