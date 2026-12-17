import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { Link } from "@/i18n/navigation";

type Member = { member_id: string; user_id: string; full_name: string | null; email: string | null; role: "owner" | "manager" | "technician"; active: boolean };

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/technicians">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminTechnicians" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminTechniciansPage({ params }: PageProps<"/[locale]/admin/technicians">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminTechnicians">
      <Body locale={locale} />
    </AdminShell>
  );
}

async function Body({ locale }: { locale: "da" | "en" }) {
  const t = await getTranslations({ locale, namespace: "AdminTechnicians" });
  const supabase = await createClient();
  const { data: shops } = await supabase.from("partners").select("id, display_name, status").order("display_name").limit(500);
  const teams = await Promise.all((shops ?? []).map(async (s) => {
    const { data } = await supabase.rpc("partner_team", { p_partner_id: s.id });
    return { shop: s as { id: string; display_name: string; status: string }, members: (data ?? []) as Member[] };
  }));
  const ids = teams.flatMap((x) => x.members.map((m) => m.user_id));
  const { data: vettedRows } = ids.length ? await supabase.rpc("vetted_technicians", { p_users: ids }) : { data: [] };
  const vetted = new Set(((vettedRows ?? []) as string[]).map(String));
  const appsLink = (
    <p><Link href="/admin/technicians/applications" className="btn btn-secondary">{t("applicationsLink")}</Link></p>
  );
  return teams.length ? (
    <>
    {appsLink}
    <ul className="flex flex-col gap-4">
      {teams.map(({ shop, members }) => (
        <li key={shop.id} className="flex flex-col gap-2 rounded-card border border-border p-4">
          <p className="flex flex-wrap items-center gap-2">
            <Link href={{ pathname: "/repair-shop", query: { id: shop.id } }} className="font-semibold text-primary underline">{shop.display_name}</Link>
            <span className="rounded-full border border-border px-2 text-sm">{shop.status}</span>
          </p>
          <ul className="flex flex-col divide-y divide-border">
            {members.map((m) => (
              <li key={m.member_id} className="flex flex-wrap justify-between gap-2 py-2">
                <span className="break-words">{m.full_name ?? m.email ?? "—"}{m.email && m.full_name ? ` · ${m.email}` : ""}{vetted.has(m.user_id) ? <span className="ml-2 inline-flex rounded-full bg-ink px-2 text-xs font-semibold text-white">{t("vetted")}</span> : null}</span>
                <span className="text-sm text-muted">{t(`roles.${m.role}`)}{m.active ? "" : ` · ${t("inactive")}`}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
    </>
  ) : <>{appsLink}<p className="text-muted">{t("empty")}</p></>;
}
