import { requireUser } from "@/server/auth/session";
import { getDatabase } from "@/server/database/connection";
import { rows } from "@/server/database/queries";
import { smtpConfigured } from "@/server/notifications/outbox";
import { roles, type Role, type UserStatus } from "@/types/domain";
import {
  inviteAction,
  resendAction,
  revokeSessionsAction,
  updateUserAction,
} from "@/app/actions/platform";
import { ActionForm } from "@/components/ui/action-form";
import {
  Badge,
  dateTime,
  humanize,
  PageHeading,
} from "@/components/ui/display";

interface Member {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  status: UserStatus;
  last_login_at: string | null;
  created_at: string;
}
export default async function UsersPage() {
  await requireUser(["super_admin"]);
  const db = await getDatabase();
  const users = await rows<Member>(
    db,
    "SELECT id,email,full_name,role,status,last_login_at,created_at FROM users ORDER BY created_at DESC LIMIT 500",
  );
  const delivery = await rows<{ status: string; count: number }>(
    db,
    "SELECT status,count(*) count FROM email_outbox GROUP BY status",
  );
  return (
    <>
      <PageHeading
        title="People & invitations"
        description="Only Super Admins can invite people, assign roles, deactivate accounts, and revoke sessions. There is no public registration."
      />
      {!smtpConfigured() && (
        <p className="notice">
          Email delivery is not configured. Invitations are securely queued, but
          will not reach users until SMTP is configured and the worker runs.
        </p>
      )}
      <section className="panel">
        <h2>Invite a colleague</h2>
        <ActionForm
          action={inviteAction}
          submit="Send invitation"
          className="inline"
        >
          <label>
            Full name
            <input name="name" required minLength={2} maxLength={100} />
          </label>
          <label>
            Email address
            <input name="email" type="email" required maxLength={254} />
          </label>
          <label>
            Role
            <select name="role" defaultValue="user">
              {roles.map((role) => (
                <option value={role} key={role}>
                  {humanize(role)}
                </option>
              ))}
            </select>
          </label>
        </ActionForm>
        <p className="muted mt-4 text-sm">
          Invitations expire after 48 hours. Resending invalidates the previous
          link.
        </p>
      </section>
      <section className="mt-8">
        <h2 className="mb-4">Company accounts</h2>
        <p className="muted mb-4 text-sm">
          Showing up to 500 accounts. Role changes revoke existing sessions.
        </p>
        <div className="space-y-4">
          {users.map((u) => (
            <article className="panel" key={u.id}>
              <div className="flex flex-wrap justify-between gap-3">
                <div>
                  <h2>{u.full_name}</h2>
                  <p>{u.email}</p>
                  <p className="muted text-xs">
                    Last sign-in: {dateTime(u.last_login_at)}
                  </p>
                </div>
                <div>
                  <Badge tone={u.status === "active" ? "positive" : "warning"}>
                    {u.status}
                  </Badge>
                  <p className="muted mt-2 text-sm">{humanize(u.role)}</p>
                </div>
              </div>
              {u.status === "invited" ? (
                <div className="mt-5">
                  <ActionForm action={resendAction} submit="Resend invitation">
                    <input type="hidden" name="userId" value={u.id} />
                  </ActionForm>
                  <ActionForm
                    className="mt-3"
                    action={updateUserAction}
                    submit="Revoke invitation & deactivate"
                    confirm="Revoke this invitation and deactivate the account?"
                  >
                    <input type="hidden" name="userId" value={u.id} />
                    <input type="hidden" name="role" value={u.role} />
                    <input type="hidden" name="status" value="deactivated" />
                  </ActionForm>
                </div>
              ) : (
                <details className="mt-5">
                  <summary>Manage account</summary>
                  <ActionForm
                    action={updateUserAction}
                    className="inline mt-4"
                    submit="Update account"
                    confirm="Apply this role/status change? Existing sessions may be revoked."
                  >
                    <input type="hidden" name="userId" value={u.id} />
                    <label>
                      Role
                      <select name="role" defaultValue={u.role}>
                        {roles.map((role) => (
                          <option value={role} key={role}>
                            {humanize(role)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Status
                      <select name="status" defaultValue={u.status}>
                        <option value="active">Active</option>
                        <option value="deactivated">Deactivated</option>
                      </select>
                    </label>
                  </ActionForm>
                  <ActionForm
                    className="mt-4"
                    action={revokeSessionsAction}
                    submit="Revoke all sessions"
                    confirm="Sign this account out on all devices?"
                  >
                    <input type="hidden" name="userId" value={u.id} />
                  </ActionForm>
                </details>
              )}
            </article>
          ))}
        </div>
      </section>
      <section className="panel mt-8">
        <h2>Email delivery</h2>
        <p className="muted">
          The worker processes queued messages with bounded retries. Account
          tokens and email contents are never shown here.
        </p>
        <dl className="mt-4 flex flex-wrap gap-8">
          {delivery.map((d) => (
            <div key={d.status}>
              <dt className="muted">{humanize(d.status)}</dt>
              <dd className="text-xl font-semibold">{d.count}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
