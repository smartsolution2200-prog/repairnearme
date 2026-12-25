"use server";

import { headers } from "next/headers";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { localeFromPath, safeNextPath, toLocale } from "./redirects";
import {
  type AuthErrorKey,
  mapSupabaseError,
  readString,
  validateEmail,
  validateName,
  validateNewPassword,
} from "./validation";

export type AuthFormState = {
  status: "idle" | "error" | "success";
  error?: AuthErrorKey;
  /** Echoed back so the email field keeps its value after an error. */
  email?: string;
};

/**
 * Public base URL used in email links. NEXT_PUBLIC_SITE_URL wins; otherwise
 * the request's own origin. Supabase only accepts links to URLs on its
 * "Redirect URLs" allow list, so a forged Origin header cannot redirect
 * users elsewhere.
 */
async function siteUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/+$/, "");
  const h = await headers();
  const origin = h.get("origin");
  if (origin) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

function confirmUrl(base: string, next: string): string {
  return `${base}/api/auth/confirm?next=${encodeURIComponent(next)}`;
}

export async function signUp(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const locale = toLocale(readString(formData, "locale"));
  const email = readString(formData, "email").trim().toLowerCase();
  const fullName = readString(formData, "fullName").trim();
  const password = readString(formData, "password");
  const confirm = readString(formData, "confirmPassword");
  const next = safeNextPath(readString(formData, "next"), `/${locale}/account`);

  const invalid =
    validateEmail(email) ??
    validateName(fullName) ??
    validateNewPassword(password, confirm);
  if (invalid) return { status: "error", error: invalid, email };

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: confirmUrl(await siteUrl(), next),
      // Read by the signup trigger to fill in the profile row.
      data: { full_name: fullName || null, preferred_locale: locale },
    },
  });

  // "Already registered" is reported as success so the form never reveals
  // which email addresses have an account.
  if (error && error.code !== "user_already_exists") {
    return { status: "error", error: mapSupabaseError(error.code), email };
  }
  return { status: "success", email };
}

export async function logIn(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const locale = toLocale(readString(formData, "locale"));
  const email = readString(formData, "email").trim().toLowerCase();
  const password = readString(formData, "password");
  const next = safeNextPath(readString(formData, "next"), `/${locale}/account`);

  if (validateEmail(email) || !password) {
    return { status: "error", error: "invalidCredentials", email };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    return { status: "error", error: mapSupabaseError(error.code), email };
  }

  return redirect({ href: stripLocale(next), locale: localeFromPath(next) });
}

export async function logOut(formData: FormData): Promise<void> {
  const locale = toLocale(readString(formData, "locale"));
  const supabase = await createClient();
  // Signs out this browser only. Other devices stay signed in.
  await supabase.auth.signOut({ scope: "local" });
  redirect({ href: "/", locale });
}

export async function requestPasswordReset(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const locale = toLocale(readString(formData, "locale"));
  const email = readString(formData, "email").trim().toLowerCase();

  const invalid = validateEmail(email);
  if (invalid) return { status: "error", error: invalid, email };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: confirmUrl(await siteUrl(), `/${locale}/reset-password`),
  });

  // Only rate limits are shown. Other outcomes look the same whether or not
  // the address has an account.
  if (error && mapSupabaseError(error.code) === "rateLimited") {
    return { status: "error", error: "rateLimited", email };
  }
  return { status: "success", email };
}

export async function updatePassword(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const locale = toLocale(readString(formData, "locale"));
  const password = readString(formData, "password");
  const confirm = readString(formData, "confirmPassword");

  const invalid = validateNewPassword(password, confirm);
  if (invalid) return { status: "error", error: invalid };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: "error", error: "sessionMissing" };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { status: "error", error: mapSupabaseError(error.code) };

  return redirect({ href: "/account?passwordUpdated=1", locale });
}

/** "/da/account?x=1" -> "/account?x=1" (next-intl adds the locale back). */
function stripLocale(path: string): string {
  const rest = path.replace(/^\/[^/?#]+/, "");
  return rest === "" ? "/" : rest;
}
