import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";

/** Contact details live on the combined "About us and contact" page. */
export default async function ContactPage({ params }: PageProps<"/[locale]/contact">) {
  const locale = toLocale((await params).locale);
  return redirect({ href: "/about", locale });
}
