import {
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "./config";

/** Keys into the "Auth.errors" messages. */
export type AuthErrorKey =
  | "emailInvalid"
  | "passwordTooShort"
  | "passwordTooLong"
  | "passwordsDoNotMatch"
  | "nameTooLong"
  | "invalidCredentials"
  | "emailNotConfirmed"
  | "weakPassword"
  | "samePassword"
  | "rateLimited"
  | "sessionMissing"
  | "linkInvalid"
  | "generic";

// Deliberately simple: one "@", something on each side, a dot in the domain.
// Supabase Auth validates the address again.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function readString(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export function validateEmail(email: string): AuthErrorKey | null {
  if (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)) {
    return "emailInvalid";
  }
  return null;
}

export function validateNewPassword(
  password: string,
  confirm: string,
): AuthErrorKey | null {
  if (password.length < PASSWORD_MIN_LENGTH) return "passwordTooShort";
  if (password.length > PASSWORD_MAX_LENGTH) return "passwordTooLong";
  if (password !== confirm) return "passwordsDoNotMatch";
  return null;
}

export function validateName(name: string): AuthErrorKey | null {
  return name.length > NAME_MAX_LENGTH ? "nameTooLong" : null;
}

/** Maps a Supabase Auth error code to a message key we can translate. */
export function mapSupabaseError(code: string | undefined): AuthErrorKey {
  switch (code) {
    case "invalid_credentials":
      return "invalidCredentials";
    case "email_not_confirmed":
      return "emailNotConfirmed";
    case "weak_password":
      return "weakPassword";
    case "same_password":
      return "samePassword";
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return "rateLimited";
    case "session_not_found":
    case "session_expired":
      return "sessionMissing";
    case "email_address_invalid":
      return "emailInvalid";
    default:
      return "generic";
  }
}
