/** Repair photos and videos: allowed types and checks shared by the page and its action. */
export const JOB_MEDIA_TYPES = {
  "image/jpeg": ["jpg", "photo"], "image/png": ["png", "photo"], "image/webp": ["webp", "photo"],
  "video/mp4": ["mp4", "video"], "video/webm": ["webm", "video"],
} as const;
export const JOB_MEDIA_STAGES = ["intake", "before", "after", "other"] as const;
/** Photos the kiosk app takes at each hand-over; nobody picks this stage by hand. */
export const HANDOVER_STAGE = "handover";
export type JobMediaStage = (typeof JOB_MEDIA_STAGES)[number];
export const JOB_MEDIA_MAX = 20 * 1024 * 1024;

/** The file's first bytes match its claimed type (not only its name). */
export function looksLikeMedia(b: Uint8Array, type: string): boolean {
  const at = (i: number) => b[i] ?? -1;
  if (type === "image/jpeg") return at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff;
  if (type === "image/png") return at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47;
  if (type === "image/webp") return at(0) === 0x52 && at(1) === 0x49 && at(8) === 0x57 && at(9) === 0x45;
  if (type === "video/mp4") return at(4) === 0x66 && at(5) === 0x74 && at(6) === 0x79 && at(7) === 0x70;
  if (type === "video/webm") return at(0) === 0x1a && at(1) === 0x45 && at(2) === 0xdf && at(3) === 0xa3;
  return false;
}
