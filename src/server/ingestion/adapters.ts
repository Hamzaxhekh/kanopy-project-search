import portal from "../../../fixtures/government-sources/procurement-portal.json";
import department from "../../../fixtures/government-sources/department-notices.json";
import regional from "../../../fixtures/government-sources/regional-opportunities.json";
import { AppError } from "../errors";
import type { SourceBatch, SourceDefinition } from "./contracts";

export const sourceDefinitions: SourceDefinition[] = [
  {
    key: "national-portal",
    name: "National Procurement Portal (mock)",
    host: "https://procurement.example.invalid",
  },
  {
    key: "digital-department",
    name: "Digital Services Department (mock)",
    host: "https://digital.example.invalid",
  },
  {
    key: "regional-board",
    name: "Regional Procurement Board (mock)",
    host: "https://regional.example.invalid",
  },
];

const defaults = {
  countryCode: "ZZ",
  procurementType: null,
  region: null,
  publishedAt: null,
  deadlineAt: null,
  publishedRaw: null,
  deadlineRaw: null,
  timezone: "UTC",
  budgetMinMinor: null,
  budgetMaxMinor: null,
  currency: null,
  budgetRaw: null,
  eligibility: null,
  instructions: null,
  sourceUpdatedAt: null,
};

export function readSource(key: string): SourceBatch {
  if (key === "national-portal")
    return {
      snapshotKind: "full",
      complete: portal.complete,
      records: portal.notices.map((r) => ({
        raw: r,
        normalized: {
          ...defaults,
          externalId: r.id,
          sourceUrl: `https://procurement.example.invalid/notices/${r.id}`,
          referenceNumber: r.reference ?? null,
          title: r.title,
          description: r.description,
          organization: r.buyer,
          region: r.region ?? null,
          procurementType: r.type ?? null,
          publishedAt: r.published ?? null,
          publishedRaw: r.published ?? null,
          deadlineAt: r.deadline ?? null,
          deadlineRaw: r.deadline ?? null,
          budgetMinMinor: r.budgetMinor ?? null,
          budgetMaxMinor: r.budgetMinor ?? null,
          currency: r.currency ?? null,
          budgetRaw: r.budgetMinor
            ? `${r.budgetMinor / 100} ${r.currency}`
            : null,
          status: r.status ?? "unknown",
          eligibility: r.eligibility ?? null,
          instructions: r.instructions ?? null,
          attachments: r.documents ?? [],
        },
      })),
    };
  if (key === "digital-department")
    return {
      snapshotKind: "full",
      complete: department.isComplete,
      records: department.items.map((r) => ({
        raw: r,
        normalized: {
          ...defaults,
          externalId: r.noticeId,
          sourceUrl: `https://digital.example.invalid/notices/${r.noticeId}`,
          referenceNumber: r.procurementRef,
          title: r.heading,
          description: r.scope,
          organization: r.department,
          region: r.location,
          procurementType: r.procedure,
          publishedAt: r.dates.issued,
          publishedRaw: r.dates.issued,
          deadlineAt: r.dates.closes,
          deadlineRaw: r.dates.closes,
          budgetMinMinor: r.amount?.minor ?? null,
          budgetMaxMinor: r.amount?.minor ?? null,
          currency: r.amount?.currency ?? null,
          budgetRaw: r.amount
            ? `${r.amount.minor / 100} ${r.amount.currency}`
            : null,
          status: r.state,
          eligibility: r.eligibility ?? null,
          instructions: r.howToApply ?? null,
          attachments: r.files.map((f) => ({ title: f.name, url: f.href })),
        },
      })),
    };
  if (key === "regional-board")
    return {
      snapshotKind: "full",
      complete: regional.complete,
      records: regional.results.map((r) => ({
        raw: r,
        normalized: {
          ...defaults,
          externalId: r.code,
          sourceUrl: `https://regional.example.invalid/notices/${r.code}`,
          referenceNumber: r.ref,
          title: r.name,
          description: r.details,
          organization: r.authority,
          region: r.area,
          procurementType: r.kind,
          publishedAt: r.issuedAt,
          publishedRaw: r.issuedAt,
          deadlineAt: r.dueAt ?? null,
          deadlineRaw: r.dueAt ?? null,
          budgetMinMinor: r.valueMinor ?? null,
          budgetMaxMinor: r.valueMinor ?? null,
          currency: r.money ?? null,
          budgetRaw: r.valueMinor ? `${r.valueMinor / 100} ${r.money}` : null,
          status: r.state,
          eligibility: r.qualification ?? null,
          instructions: r.submission ?? null,
          attachments: r.links,
        },
      })),
    };
  throw new AppError(
    "This source adapter is not registered.",
    "UNKNOWN_ADAPTER",
  );
}
