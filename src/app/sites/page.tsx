import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { SitesManager } from "@/components/sites-manager";
import { auth } from "@/lib/auth";
import { listUserSites } from "@/lib/sites/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function SitesPage() {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/");
  }

  const { items } = await listUserSites(session.user.id, {
    page: 1,
    pageSize: 50,
  });

  const initialSites = items.map((site) => ({
    id: site.id,
    url: site.url,
    hostname: site.hostname,
    label: site.label,
    isActive: site.isActive,
    verificationStatus: site.verificationStatus,
    verificationMethod: site.verificationMethod,
    verifiedAt: site.verifiedAt ? site.verifiedAt.toISOString() : null,
    createdAt: site.createdAt.toISOString(),
    updatedAt: site.updatedAt.toISOString(),
  }));

  return (
    <AppShell
      user={{
        name: session.user.name ?? null,
        email: session.user.email ?? null,
      }}
      breadcrumbs={[{ label: "Websites" }]}
    >
      <SitesManager initialSites={initialSites} />
    </AppShell>
  );
}
