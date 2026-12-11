import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";

/**
 * The separate cart was merged into the booking checkout (one repair, one
 * checkout, pay right away). Old links land on the customer's bookings.
 */
export default async function CartPage({ params }: PageProps<"/[locale]/cart">) {
  const locale = toLocale((await params).locale);
  return redirect({ href: "/bookings", locale });
}
