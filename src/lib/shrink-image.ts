/**
 * Makes a picture smaller in the browser before it is sent. This also removes the
 * hidden data phones put in pictures, such as the exact place it was taken.
 * Anything that is not a readable picture is returned as it is.
 */
export async function shrinkImage(file: File, maxSide: number, type: "image/jpeg" | "image/webp" = "image/jpeg"): Promise<File> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    // A browser that cannot write WebP gives a PNG instead, so the name follows the result.
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.85));
    return blob ? new File([blob], `photo.${blob.type.split("/")[1].replace("jpeg", "jpg")}`, { type: blob.type }) : file;
  } catch {
    return file;
  }
}
