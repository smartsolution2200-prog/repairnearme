import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { deleteAddress, makeDefaultAddress } from "@/lib/addresses/actions";
import { addressLine, toSavedAddress } from "@/lib/addresses/validation";
import { FormMessage } from "@/components/auth/FormParts";
import AddressForm from "@/components/addresses/AddressForm";

export async function generateMetadata({ params }: PageProps<"/[locale]/addresses">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Addresses" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AddressesPage({ params, searchParams }: PageProps<"/[locale]/addresses">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Addresses" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Addresses locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Addresses({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const result = await getUserAccess();
  if (!result) return redirect({ href: { pathname: "/login", query: { next: `/${locale}/addresses` } }, locale });
  const t = await getTranslations({ locale, namespace: "Addresses" });
  const sp = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("addresses")
    .select("id, label, street, postcode, city, is_default")
    .eq("user_id", result.user.id)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true });
  if (error) console.error("addresses load failed", error.code);
  const list = (data ?? []).map((r) => toSavedAddress(r as Record<string, unknown>));
  const notice = sp.done === "added" ? "addedNotice" : sp.done === "default" ? "defaultNotice" : sp.done === "deleted" ? "deletedNotice" : null;

  return (
    <>
      <p>
        <Link href="/account" className="text-sm font-semibold text-primary underline">{t("backToAccount")}</Link>
      </p>
      <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      {notice ? <FormMessage tone="success">{t(notice)}</FormMessage> : null}
      {sp.error || error ? <FormMessage tone="error">{t("error")}</FormMessage> : null}

      {list.length ? (
        <ul className="flex flex-col gap-3" aria-label={t("listLabel")}>
          {list.map((a) => (
            <li key={a.id} className="flex flex-col gap-3 rounded-card border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-col gap-1">
                <p className="font-semibold">{a.label ?? t("noLabel")}</p>
                <p className="break-words">{a.street}, {a.postcode} {a.city}</p>
                {a.isDefault ? <p className="text-sm font-semibold text-primary">{t("isDefault")}</p> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {!a.isDefault ? (
                  <form action={makeDefaultAddress}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="addressId" value={a.id} />
                    <button type="submit" aria-label={t("makeDefaultFor", { address: addressLine(a) })}
                      className="inline-flex min-h-11 items-center justify-center rounded-full border border-primary px-4 font-semibold text-primary hover:bg-card">
                      {t("setDefault")}
                    </button>
                  </form>
                ) : null}
                <form action={deleteAddress}>
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="addressId" value={a.id} />
                  <button type="submit" aria-label={t("deleteFor", { address: addressLine(a) })}
                    className="inline-flex min-h-11 items-center justify-center rounded-full border border-danger px-4 font-semibold text-danger hover:bg-danger-soft">
                    {t("delete")}
                  </button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-card border border-border p-4 text-muted">{t("empty")}</p>
      )}
      <AddressForm />
      <p className="text-sm text-muted">{t("privacyNote")}</p>
    </>
  );
}
