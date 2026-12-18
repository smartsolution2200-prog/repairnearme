// Private (freelance) technician application: reading, checking and the
// vetting steps. Pure functions, shared by the form action, the admin page
// and the unit tests. The database checks the same rules again.

export const TECH_FIELDS = [
  "fullName", "phone", "email", "area", "cvr", "yearsExperience", "experience",
  "ref1Name", "ref1Phone", "ref2Name", "ref2Phone",
] as const;
export type TechField = (typeof TECH_FIELDS)[number] | "deviceTypes" | "repairTypes" | "ownTools" | "transport"
  | "consentRecord" | "consentTest" | "consentGdpr" | "files";
export type TechErrors = Partial<Record<TechField, "required" | "invalid" | "tooLong" | "tooMany">>;

export const TRANSPORTS = ["car", "bike", "public"] as const;
export type Transport = (typeof TRANSPORTS)[number];

export type TechValues = {
  fullName: string; phone: string; email: string; area: string; cvr: string; yearsExperience: string; experience: string;
  ref1Name: string; ref1Phone: string; ref2Name: string; ref2Phone: string;
  deviceTypes: string[]; repairTypes: string[]; ownTools: "" | "yes" | "no"; transport: string;
  consentRecord: boolean; consentTest: boolean; consentGdpr: boolean;
};

/** Certificates and course papers: at most 3 files of 10 MB, PDF, JPG or PNG. */
export const TECH_FILE_TYPES = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" } as const;
export const TECH_FILE_MAX = 10 * 1024 * 1024;
export const TECH_FILES = 3;

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const digits = (v: string) => v.replace(/[\s-]/g, "");

export function readTechnicianApplication(
  get: (k: string) => unknown,
  getAll: (k: string) => unknown[],
): TechValues {
  const list = (k: string) => [...new Set(getAll(k).map(clean).filter((s) => /^[a-z0-9-]{1,60}$/.test(s)))];
  const tools = clean(get("ownTools"));
  return {
    fullName: clean(get("fullName")),
    phone: digits(clean(get("phone"))),
    email: clean(get("email")).toLowerCase(),
    area: clean(get("area")),
    cvr: digits(clean(get("cvr"))),
    yearsExperience: clean(get("yearsExperience")),
    experience: typeof get("experience") === "string" ? String(get("experience")).trim() : "",
    ref1Name: clean(get("ref1Name")),
    ref1Phone: digits(clean(get("ref1Phone"))),
    ref2Name: clean(get("ref2Name")),
    ref2Phone: digits(clean(get("ref2Phone"))),
    deviceTypes: list("deviceTypes"),
    repairTypes: list("repairTypes"),
    ownTools: tools === "yes" || tools === "no" ? tools : "",
    transport: clean(get("transport")),
    consentRecord: get("consentRecord") === "on",
    consentTest: get("consentTest") === "on",
    consentGdpr: get("consentGdpr") === "on",
  };
}

const PHONE = /^\+?[0-9]{8,15}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function validateTechnicianApplication(v: TechValues): TechErrors {
  const e: TechErrors = {};
  const text = (k: "fullName" | "area" | "ref1Name" | "ref2Name", max: number) => {
    if (v[k].length < 2) e[k] = "required";
    else if (v[k].length > max) e[k] = "tooLong";
  };
  text("fullName", 120);
  text("area", 200);
  text("ref1Name", 120);
  text("ref2Name", 120);
  for (const k of ["phone", "ref1Phone", "ref2Phone"] as const) {
    if (!v[k]) e[k] = "required";
    else if (!PHONE.test(v[k])) e[k] = "invalid";
  }
  if (!v.email) e.email = "required";
  else if (v.email.length > 254 || !EMAIL.test(v.email)) e.email = "invalid";
  if (v.cvr && !/^[0-9]{8}$/.test(v.cvr)) e.cvr = "invalid";
  if (!v.yearsExperience) e.yearsExperience = "required";
  else if (!/^[0-9]{1,2}$/.test(v.yearsExperience) || Number(v.yearsExperience) > 60) e.yearsExperience = "invalid";
  if (v.experience.length < 20) e.experience = "required";
  else if (v.experience.length > 2000) e.experience = "tooLong";
  if (!v.deviceTypes.length) e.deviceTypes = "required";
  else if (v.deviceTypes.length > 20) e.deviceTypes = "tooMany";
  if (!v.repairTypes.length) e.repairTypes = "required";
  else if (v.repairTypes.length > 40) e.repairTypes = "tooMany";
  if (!v.ownTools) e.ownTools = "required";
  if (!(TRANSPORTS as readonly string[]).includes(v.transport)) e.transport = "required";
  if (!v.consentRecord) e.consentRecord = "required";
  if (!v.consentTest) e.consentTest = "required";
  if (!v.consentGdpr) e.consentGdpr = "required";
  return e;
}

/** The payload for submit_technician_application() in the database. */
export function toApplicationPayload(v: TechValues) {
  return {
    full_name: v.fullName, phone: v.phone, email: v.email, area: v.area, cvr: v.cvr || null,
    device_types: v.deviceTypes, repair_types: v.repairTypes, years_experience: Number(v.yearsExperience),
    experience: v.experience, own_tools: v.ownTools === "yes", transport: v.transport,
    ref1_name: v.ref1Name, ref1_phone: v.ref1Phone, ref2_name: v.ref2Name, ref2_phone: v.ref2Phone,
    consent_record: v.consentRecord, consent_test: v.consentTest, consent_gdpr: v.consentGdpr,
  };
}

/** True when the first bytes match the claimed file type (PDF, JPEG or PNG). */
export function looksLikeTechFile(b: Uint8Array, type: string): boolean {
  if (type === "application/pdf") return b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
  if (type === "image/jpeg") return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (type === "image/png") return b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  return false;
}

/** Checks the chosen files before anything is stored. */
export function checkTechFiles(files: { size: number; type: string }[]): "ok" | "tooMany" | "invalid" {
  if (files.length > TECH_FILES) return "tooMany";
  return files.every((f) => f.type in TECH_FILE_TYPES && f.size > 0 && f.size <= TECH_FILE_MAX) ? "ok" : "invalid";
}

// --- Vetting steps -----------------------------------------------------------

export const TECH_STATUSES = ["applied", "interview", "trial", "approved", "rejected"] as const;
export type TechStatus = (typeof TECH_STATUSES)[number];

/** The steps an admin may move an application to from its current step. */
export function nextTechStatuses(s: TechStatus): TechStatus[] {
  if (s === "applied") return ["interview", "rejected"];
  if (s === "interview") return ["trial", "rejected"];
  if (s === "trial") return ["approved", "rejected"];
  return [];
}

export type Checks = { testResult: "passed" | "failed" | null; recordSeenOn: string | null; contractSignedOn: string | null; maxOpenJobs: number | null };

/** What is still missing before approval (empty when it may be approved). */
export function missingForApproval(c: Checks): ("test" | "record" | "contract" | "level")[] {
  const out: ("test" | "record" | "contract" | "level")[] = [];
  if (c.testResult !== "passed") out.push("test");
  if (!c.recordSeenOn) out.push("record");
  if (!c.contractSignedOn) out.push("contract");
  if (!c.maxOpenJobs) out.push("level");
  return out;
}
