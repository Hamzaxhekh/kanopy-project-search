import { z } from "zod";
import type { Relevance } from "@/types/domain";
import { one, type Database } from "../database/queries";

export const policySchema = z.object({
  categories: z
    .array(
      z.object({
        slug: z
          .string()
          .regex(/^[a-z][a-z0-9-]*$/)
          .max(80),
        name: z.string().min(2).max(100),
        terms: z.array(z.string().trim().min(2).max(100)).min(1).max(30),
      }),
    )
    .min(1)
    .max(30),
  excludeTerms: z.array(z.string().trim().min(2).max(100)).max(30),
  mixedTerms: z.array(z.string().trim().min(2).max(100)).max(30),
});
export type Policy = z.infer<typeof policySchema>;
export const defaultPolicy: Policy = {
  categories: [
    {
      slug: "web-development",
      name: "Web development",
      terms: ["web portal", "web application", "website"],
    },
    {
      slug: "mobile",
      name: "Mobile applications",
      terms: ["mobile application", "ios", "android"],
    },
    {
      slug: "enterprise",
      name: "Enterprise systems",
      terms: ["erp", "enterprise system", "learning management"],
    },
    { slug: "cloud", name: "Cloud & DevOps", terms: ["cloud", "devops"] },
    {
      slug: "data",
      name: "Data & analytics",
      terms: ["data analytics", "data engineering", "data platform"],
    },
    {
      slug: "ai",
      name: "AI & machine learning",
      terms: ["machine learning", "artificial intelligence"],
    },
    {
      slug: "maintenance",
      name: "Software maintenance",
      terms: [
        "software maintenance",
        "application maintenance",
        "website maintenance",
        "software support",
      ],
    },
    {
      slug: "integration",
      name: "Systems integration",
      terms: ["systems integration", "integrate existing", "integration"],
    },
    {
      slug: "testing",
      name: "QA & testing",
      terms: ["software testing", "qa services", "regression testing"],
    },
    {
      slug: "security",
      name: "Cybersecurity",
      terms: ["cybersecurity", "security assessment"],
    },
    {
      slug: "software",
      name: "Custom software",
      terms: ["software development", "develop a", "software platform"],
    },
  ],
  excludeTerms: ["furniture only", "hardware only", "no it services"],
  mixedTerms: ["classroom hardware", "supply hardware"],
};

export interface PolicyRow {
  id: string;
  version: number;
  name: string;
  definition_json: string;
}
export async function activePolicy(db: Database): Promise<PolicyRow> {
  const policy = await one<PolicyRow>(
    db,
    "SELECT * FROM classification_policies ORDER BY version DESC LIMIT 1",
  );
  if (!policy)
    throw new Error("Initialize the platform before importing sources.");
  return policy;
}

export function classify(
  title: string,
  description: string,
  policy: Policy,
): { decision: Relevance; matches: string[]; reason: string } {
  const text = `${title} ${description}`.toLowerCase();
  const excluded = policy.excludeTerms.filter((term) =>
    text.includes(term.toLowerCase()),
  );
  const matched = policy.categories.filter((category) =>
    category.terms.some((term) => text.includes(term.toLowerCase())),
  );
  const mixed = policy.mixedTerms.some((term) =>
    text.includes(term.toLowerCase()),
  );
  if (excluded.length)
    return {
      decision: "not_relevant",
      matches: [],
      reason: `Excluded by explicit scope: ${excluded.join(", ")}.`,
    };
  if (!matched.length)
    return {
      decision: "needs_review",
      matches: [],
      reason:
        "Insufficient software scope to classify automatically. Review the original notice.",
    };
  return {
    decision: mixed ? "needs_review" : "relevant",
    matches: matched.map((c) => c.slug),
    reason: `${mixed ? "Mixed hardware/software scope. " : ""}Software categories matched: ${matched.map((c) => c.name).join(", ")}.`,
  };
}
