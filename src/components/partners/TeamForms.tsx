"use client";

import { useActionState, useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FormMessage, SubmitButton } from "@/components/auth/FormParts";
import {
  type TeamState,
  acceptInvite,
  invitePerson,
  revokeInvite,
  updateMember,
} from "@/lib/partners/team-actions";

const IDLE: TeamState = { status: "idle" };
const SELECT =
  "min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground aria-invalid:border-danger";
const SMALL_BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 text-sm font-semibold hover:bg-background disabled:opacity-70";

function Hidden({ partnerId }: { partnerId?: string }) {
  const locale = useLocale();
  return (
    <>
      <input type="hidden" name="locale" value={locale} />
      {partnerId ? <input type="hidden" name="partnerId" value={partnerId} /> : null}
    </>
  );
}

function ErrorText({ state }: { state: TeamState }) {
  const t = useTranslations("Partners.team");
  if (state.status !== "error") return null;
  return <FormMessage tone="error">{t(`errors.${state.error ?? "generic"}`)}</FormMessage>;
}

export function InviteForm({ partnerId }: { partnerId: string }) {
  const t = useTranslations("Partners.team");
  const tr = useTranslations("Partners.team.roles");
  const [state, action] = useActionState(invitePerson, IDLE);
  const ref = useRef<HTMLFormElement>(null);
  const fe = state.fieldErrors ?? {};

  useEffect(() => {
    if (state.status === "idle") return;
    const form = ref.current;
    const bad = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (bad) bad.focus();
    if (state.status === "saved") form?.reset();
  }, [state]);

  return (
    <form ref={ref} action={action} noValidate className="flex flex-col gap-4">
      <Hidden partnerId={partnerId} />
      {state.status === "saved" ? <FormMessage tone="success">{t("invited")}</FormMessage> : null}
      <ErrorText state={state} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="invite-email" className="text-sm font-semibold">
          {t("emailLabel")}
        </label>
        <input
          id="invite-email"
          name="email"
          type="email"
          autoComplete="off"
          maxLength={254}
          defaultValue={state.status === "error" ? state.values?.email : ""}
          aria-invalid={fe.email ? true : undefined}
          aria-describedby={fe.email ? "invite-email-error" : undefined}
          className={SELECT}
        />
        {fe.email ? (
          <p id="invite-email-error" className="text-sm text-danger">
            {t(`fieldErrors.${fe.email}`)}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="invite-role" className="text-sm font-semibold">
          {t("roleLabel")}
        </label>
        <select
          id="invite-role"
          name="role"
          defaultValue={state.status === "error" ? state.values?.role || "technician" : "technician"}
          aria-invalid={fe.role ? true : undefined}
          className={SELECT}
        >
          <option value="technician">{tr("technician")}</option>
          <option value="manager">{tr("manager")}</option>
        </select>
        <p className="text-sm text-muted">{t("roleHint")}</p>
      </div>
      <div>
        <SubmitButton pendingLabel={t("sending")}>{t("invite")}</SubmitButton>
      </div>
    </form>
  );
}

export function RevokeInvite({ partnerId, inviteId, email }: { partnerId: string; inviteId: string; email: string }) {
  const t = useTranslations("Partners.team");
  const [state, action] = useActionState(revokeInvite, IDLE);
  return (
    <form action={action} className="flex flex-col gap-2">
      <Hidden partnerId={partnerId} />
      <input type="hidden" name="inviteId" value={inviteId} />
      <ErrorText state={state} />
      <button type="submit" className={SMALL_BUTTON} aria-label={t("revokeFor", { email })}>
        {t("revoke")}
      </button>
    </form>
  );
}

export function MemberControls({
  partnerId,
  memberId,
  role,
  active,
  name,
  lastOwner,
}: {
  partnerId: string;
  memberId: string;
  role: string;
  active: boolean;
  name: string;
  /** The only active owner: their access cannot be removed. */
  lastOwner: boolean;
}) {
  const t = useTranslations("Partners.team");
  const tr = useTranslations("Partners.team.roles");
  const [roleState, roleAction] = useActionState(updateMember, IDLE);
  const [activeState, activeAction] = useActionState(updateMember, IDLE);
  const selectId = `role-${memberId}`;
  return (
    <div className="flex flex-col gap-3">
      <form action={roleAction} className="flex flex-wrap items-end gap-2">
        <Hidden partnerId={partnerId} />
        <input type="hidden" name="memberId" value={memberId} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={selectId} className="text-sm font-semibold">
            {t("roleFor", { name })}
          </label>
          {/* Remount after a refused change so the select shows the saved role. */}
          <select key={`${role}-${roleState.status}-${roleState.error ?? ""}`} id={selectId} name="role" defaultValue={role} className={SELECT}>
            <option value="owner">{tr("owner")}</option>
            <option value="manager">{tr("manager")}</option>
            <option value="technician">{tr("technician")}</option>
          </select>
        </div>
        <button type="submit" className={SMALL_BUTTON}>
          {t("changeRole")}
        </button>
      </form>
      <ErrorText state={roleState} />
      {roleState.status === "saved" ? <FormMessage tone="success">{t("updated")}</FormMessage> : null}
      {lastOwner ? null : (
        <form action={activeAction}>
          <Hidden partnerId={partnerId} />
          <input type="hidden" name="memberId" value={memberId} />
          <input type="hidden" name="active" value={active ? "false" : "true"} />
          <button type="submit" className={SMALL_BUTTON} aria-label={active ? t("deactivateFor", { name }) : t("reactivateFor", { name })}>
            {active ? t("deactivate") : t("reactivate")}
          </button>
        </form>
      )}
      <ErrorText state={activeState} />
    </div>
  );
}

export function AcceptInvite({ inviteId, partnerName }: { inviteId: string; partnerName: string }) {
  const t = useTranslations("Partners.team");
  const [state, action] = useActionState(acceptInvite, IDLE);
  return (
    <form action={action} className="flex flex-col gap-2">
      <Hidden />
      <input type="hidden" name="inviteId" value={inviteId} />
      <ErrorText state={state} />
      {state.status === "saved" ? <FormMessage tone="success">{t("accepted", { name: partnerName })}</FormMessage> : null}
      {state.status === "saved" ? null : (
        <div>
          <SubmitButton pendingLabel={t("accepting")}>{t("accept")}</SubmitButton>
        </div>
      )}
    </form>
  );
}
