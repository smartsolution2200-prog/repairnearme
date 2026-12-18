/** Contract texts: plain lines with "# title", "## heading" and "- point". Pure functions, shared by the page and the PDF. */

export const CONTRACT_KINDS = ["shop", "technician", "kiosk"] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];
export const isContractKind = (v: unknown): v is ContractKind => (CONTRACT_KINDS as readonly unknown[]).includes(v);

export type ContractBlock =
  | { type: "title"; text: string }
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "list"; items: string[] };

export function contractBlocks(body: string): ContractBlock[] {
  const out: ContractBlock[] = [];
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const last = out.at(-1);
    if (line.startsWith("- ")) {
      if (last?.type === "list") last.items.push(line.slice(2).trim());
      else out.push({ type: "list", items: [line.slice(2).trim()] });
    } else if (line.startsWith("## ")) out.push({ type: "heading", text: line.slice(3).trim() });
    else if (line.startsWith("# ")) out.push({ type: "title", text: line.slice(2).trim() });
    else out.push({ type: "text", text: line });
  }
  return out;
}

export type ContractState = {
  kind: ContractKind; subject_id: string; name: string; cvr: string | null; address: string | null; stage: string;
  /** May work: signed some version, or here before contracts existed. */
  ok: boolean;
  checked_at: string | null;
  current: { id: string; version: number; body_da: string; body_en: string } | null;
  signatures: { id: string; version_id: string; version: number; signer_name: string; signed_at: string }[];
};

/** What this party can do now: nothing left, sign, or wait (for the check, or for the contract to open). */
export function contractStep(s: Pick<ContractState, "checked_at" | "current" | "signatures" | "stage">): "signed" | "sign" | "check" | "notOpen" | "paused" {
  if (s.current ? s.signatures.some((x) => x.version_id === s.current!.id) : s.signatures.length > 0) return "signed";
  if (!s.current) return "notOpen";
  if (s.stage === "suspended" || s.stage === "inactive") return "paused";
  return s.checked_at ? "sign" : "check";
}
