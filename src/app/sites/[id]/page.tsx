import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { SiteDetailClient } from "@/components/site-detail-client";
import { auth } from "@/lib/auth";
import { getUserSite } from "@/lib/sites/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function SiteDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/");
  }

  const { id } = await params;

  let site;
  try {
    site = await getUserSite(session.user.id, id);
  } catch {
    notFound();
  }

  return (
    <AppShell
      user={{
        name: session.user.name ?? null,
        email: session.user.email ?? null,
      }}
      breadcrumbs={[
        { label: "Websites", href: "/sites" },
        { label: site.hostname },
      ]}
    >
      <SiteDetailClient
        initialSite={{
          id: site.id,
          url: site.url,
          hostname: site.hostname,
          label: site.label,
          isActive: site.isActive,
          verificationStatus: site.verificationStatus,
          verificationMethod: site.verificationMethod,
          hasActiveChallenge: site.hasActiveChallenge,
          verificationExpiresAt: site.verificationExpiresAt
            ? site.verificationExpiresAt.toISOString()
            : null,
          verifiedAt: site.verifiedAt ? site.verifiedAt.toISOString() : null,
          createdAt: site.createdAt.toISOString(),
          updatedAt: site.updatedAt.toISOString(),
        }}
      />
    </AppShell>
  );
}
