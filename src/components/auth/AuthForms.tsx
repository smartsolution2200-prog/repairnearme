"use client";

import { useActionState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Link } from "@/i18n/navigation";
import {
  type AuthFormState,
  logIn,
  requestPasswordReset,
  signUp,
  updatePassword,
} from "@/lib/auth/actions";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/config";
import type { AuthErrorKey } from "@/lib/auth/validation";
import { Field, FormMessage, SubmitButton } from "./FormParts";

const initialState: AuthFormState = { status: "idle" };
const ERROR_ID = "form-error";

// Which field an error belongs to, so that field is marked invalid.
const ERROR_FIELD: Partial<Record<AuthErrorKey, string>> = {
  emailInvalid: "email",
  nameTooLong: "fullName",
  passwordTooShort: "password",
  passwordTooLong: "password",
  weakPassword: "password",
  samePassword: "password",
  passwordsDoNotMatch: "confirmPassword",
};

function errorIdFor(state: AuthFormState, field: string) {
  if (state.status !== "error" || !state.error) return undefined;
  const target = ERROR_FIELD[state.error];
  return target === undefined || target === field ? ERROR_ID : undefined;
}

const linkClass =
  "font-semibold text-primary underline-offset-4 hover:underline";

export function LoginForm() {
  const t = useTranslations("Auth");
  const locale = useLocale();
  const searchParams = useSearchParams();
  const [state, action] = useActionState(logIn, initialState);
  const linkError = searchParams.get("error") === "link";

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="next" value={searchParams.get("next") ?? ""} />
      {state.status === "error" && state.error ? (
        <FormMessage id={ERROR_ID} tone="error">
          {t(`errors.${state.error}`, { min: PASSWORD_MIN_LENGTH })}
        </FormMessage>
      ) : linkError ? (
        <FormMessage tone="error">{t("errors.linkInvalid")}</FormMessage>
      ) : null}
      <Field
        id="email"
        type="email"
        label={t("email")}
        autoComplete="email"
        required
        defaultValue={state.email}
        errorId={errorIdFor(state, "email")}
      />
      <Field
        id="password"
        type="password"
        label={t("password")}
        autoComplete="current-password"
        required
        errorId={errorIdFor(state, "password")}
      />
      <SubmitButton pendingLabel={t("login.pending")}>
        {t("login.submit")}
      </SubmitButton>
      <p className="text-sm">
        <Link href="/forgot-password" className={linkClass}>
          {t("login.forgotLink")}
        </Link>
      </p>
      <p className="text-sm text-muted">
        {t("login.noAccount")}{" "}
        <Link href="/signup" className={linkClass}>
          {t("login.signupLink")}
        </Link>
      </p>
    </form>
  );
}

export function SignupForm() {
  const t = useTranslations("Auth");
  const locale = useLocale();
  const searchParams = useSearchParams();
  const [state, action] = useActionState(signUp, initialState);

  if (state.status === "success") {
    return (
      <FormMessage tone="success">
        <p className="font-semibold">{t("signup.successTitle")}</p>
        <p className="mt-1">
          {t("signup.successBody", { email: state.email ?? "" })}
        </p>
      </FormMessage>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="next" value={searchParams.get("next") ?? ""} />
      {state.status === "error" && state.error ? (
        <FormMessage id={ERROR_ID} tone="error">
          {t(`errors.${state.error}`, { min: PASSWORD_MIN_LENGTH })}
        </FormMessage>
      ) : null}
      <Field
        id="fullName"
        type="text"
        label={t("fullName")}
        hint={t("optional")}
        autoComplete="name"
        maxLength={200}
        errorId={errorIdFor(state, "fullName")}
      />
      <Field
        id="email"
        type="email"
        label={t("email")}
        autoComplete="email"
        required
        defaultValue={state.email}
        errorId={errorIdFor(state, "email")}
      />
      <Field
        id="password"
        type="password"
        label={t("password")}
        hint={t("passwordHint", { min: PASSWORD_MIN_LENGTH })}
        autoComplete="new-password"
        minLength={PASSWORD_MIN_LENGTH}
        required
        errorId={errorIdFor(state, "password")}
      />
      <Field
        id="confirmPassword"
        type="password"
        label={t("confirmPassword")}
        autoComplete="new-password"
        required
        errorId={errorIdFor(state, "confirmPassword")}
      />
      <SubmitButton pendingLabel={t("signup.pending")}>
        {t("signup.submit")}
      </SubmitButton>
      <p className="text-sm text-muted">
        {t("signup.haveAccount")}{" "}
        <Link href="/login" className={linkClass}>
          {t("signup.loginLink")}
        </Link>
      </p>
    </form>
  );
}

export function ForgotPasswordForm() {
  const t = useTranslations("Auth");
  const locale = useLocale();
  const [state, action] = useActionState(requestPasswordReset, initialState);

  if (state.status === "success") {
    return (
      <FormMessage tone="success">
        <p className="font-semibold">{t("forgot.successTitle")}</p>
        <p className="mt-1">
          {t("forgot.successBody", { email: state.email ?? "" })}
        </p>
      </FormMessage>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {state.status === "error" && state.error ? (
        <FormMessage id={ERROR_ID} tone="error">
          {t(`errors.${state.error}`, { min: PASSWORD_MIN_LENGTH })}
        </FormMessage>
      ) : null}
      <Field
        id="email"
        type="email"
        label={t("email")}
        autoComplete="email"
        required
        defaultValue={state.email}
        errorId={errorIdFor(state, "email")}
      />
      <SubmitButton pendingLabel={t("forgot.pending")}>
        {t("forgot.submit")}
      </SubmitButton>
      <p className="text-sm">
        <Link href="/login" className={linkClass}>
          {t("forgot.backToLogin")}
        </Link>
      </p>
    </form>
  );
}

export function ResetPasswordForm() {
  const t = useTranslations("Auth");
  const locale = useLocale();
  const [state, action] = useActionState(updatePassword, initialState);

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {state.status === "error" && state.error ? (
        <FormMessage id={ERROR_ID} tone="error">
          {t(`errors.${state.error}`, { min: PASSWORD_MIN_LENGTH })}
          {state.error === "sessionMissing" ? (
            <>
              {" "}
              <Link href="/forgot-password" className="font-semibold underline">
                {t("reset.requestNewLink")}
              </Link>
            </>
          ) : null}
        </FormMessage>
      ) : null}
      <Field
        id="password"
        type="password"
        label={t("newPassword")}
        hint={t("passwordHint", { min: PASSWORD_MIN_LENGTH })}
        autoComplete="new-password"
        minLength={PASSWORD_MIN_LENGTH}
        required
        errorId={errorIdFor(state, "password")}
      />
      <Field
        id="confirmPassword"
        type="password"
        label={t("confirmPassword")}
        autoComplete="new-password"
        required
        errorId={errorIdFor(state, "confirmPassword")}
      />
      <SubmitButton pendingLabel={t("reset.pending")}>
        {t("reset.submit")}
      </SubmitButton>
    </form>
  );
}
