import { requireUser } from "@/server/auth/session";
import { getDatabase } from "@/server/database/connection";
import { activePolicy } from "@/server/classification/policy";
import { ActionForm } from "@/components/ui/action-form";
import { PageHeading } from "@/components/ui/display";
import { policyAction } from "@/app/actions/platform";

export default async function SettingsPage() {
  await requireUser(["super_admin"]);
  const policy = await activePolicy(await getDatabase());
  return (
    <>
      <PageHeading
        title="Classification rules"
        description="Versioned, explainable software-relevance rules. Publishing a policy reclassifies current automatic decisions and preserves manual overrides."
      />
      <section className="panel">
        <h2>Current policy: version {policy.version}</h2>
        <p className="muted mb-5">
          Use category slugs, names and matching phrases. Explicit exclusions
          take precedence; mixed-scope terms route opportunities for review.
          Matching is case-insensitive and phrase-based, not an AI confidence
          score.
        </p>
        <ActionForm
          action={policyAction}
          submit="Publish new policy version"
          confirm="Publish and apply these rules to all automatically classified listings?"
        >
          <label>
            Policy name
            <input
              name="name"
              required
              minLength={2}
              maxLength={100}
              defaultValue={policy.name}
            />
          </label>
          <label>
            Rule definition (JSON)
            <textarea
              name="definition"
              required
              maxLength={50000}
              defaultValue={JSON.stringify(
                JSON.parse(policy.definition_json),
                null,
                2,
              )}
              className="min-h-96 font-mono text-sm"
              spellCheck={false}
            />
          </label>
        </ActionForm>
      </section>
    </>
  );
}
