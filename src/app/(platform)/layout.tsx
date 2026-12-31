import Link from "next/link";
import type { ReactNode } from "react";
import { requireUser } from "@/server/auth/session";
import { canManage, isSuperAdmin } from "@/config/permissions";
import { logoutAction } from "@/app/actions/auth";
import { humanize } from "@/components/ui/display";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function PlatformLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await requireUser();
  return (
    <div className="workspace">
      <aside className="sidebar">
        <Link href="/opportunities" className="brand">
          <span className="brand-mark">PD</span>
          <span>
            Procurement
            <br />
            Desk
          </span>
        </Link>
        <nav aria-label="Main navigation">
          <Link href="/opportunities">All opportunities</Link>
          <Link href="/bookmarks">My bookmarks</Link>
          <Link href="/sources">Government sources</Link>
          {canManage(user.role) && <Link href="/reviews">Review queue</Link>}
          {isSuperAdmin(user.role) && (
            <>
              <Link href="/administration/users">People & invitations</Link>
              <Link href="/administration/settings">Classification rules</Link>
              <Link href="/administration/audit">Audit history</Link>
            </>
          )}
        </nav>
        <div className="user-info">
          <div>
            <strong>{user.full_name}</strong>
            <small>{humanize(user.role)}</small>
          </div>
          <form action={logoutAction}>
            <button type="submit">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="main-content" id="main-content">
        <div className="mock-notice">
          <strong>Demonstration sources.</strong> Listings and authorities are
          fictional. Source links use reserved, non-working domains. This is not
          a live government feed.
        </div>
        {children}
      </main>
    </div>
  );
}
