/** Checks for model pictures, shared by the admin page and its actions (unit-tested). */
export const MODEL_IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export const MODEL_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export type ModelImageProblem = "imageMissing" | "imageType" | "imageSize";

export function modelImageProblem(file: { type: string; size: number } | null): ModelImageProblem | null {
  if (!file || file.size === 0) return "imageMissing";
  if (!(file.type in MODEL_IMAGE_TYPES)) return "imageType";
  if (file.size > MODEL_IMAGE_MAX_BYTES) return "imageSize";
  return null;
}

/** "models/<model id>-<time>.<ext>": a new name each time, so browsers never show an old picture. */
export function modelImagePath(modelId: string, type: keyof typeof MODEL_IMAGE_TYPES, now = Date.now()): string {
  return `models/${modelId}-${now.toString(36)}.${MODEL_IMAGE_TYPES[type]}`;
}

/** "categories/<category id>-<time>.<ext>", for the main categories' pictures. */
export function categoryImagePath(id: string, type: keyof typeof MODEL_IMAGE_TYPES, now = Date.now()): string {
  return `categories/${id}-${now.toString(36)}.${MODEL_IMAGE_TYPES[type]}`;
}

/** The file really is a JPEG, PNG or WebP picture (checks the first bytes, not only the name). */
export function looksLikeImage(bytes: Uint8Array, type: string): boolean {
  const b = (i: number) => bytes[i] ?? -1;
  if (type === "image/jpeg") return b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff;
  if (type === "image/png") return b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47;
  if (type === "image/webp") return b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50;
  return false;
}
