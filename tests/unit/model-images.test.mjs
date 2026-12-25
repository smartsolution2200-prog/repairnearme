import { test } from "node:test";
import assert from "node:assert/strict";
import { categoryImagePath, modelImageProblem, modelImagePath, looksLikeImage, MODEL_IMAGE_MAX_BYTES } from "../../src/lib/admin/model-images.ts";

test("only small JPEG, PNG or WebP pictures are accepted", () => {
  assert.equal(modelImageProblem(null), "imageMissing");
  assert.equal(modelImageProblem({ type: "image/png", size: 0 }), "imageMissing");
  assert.equal(modelImageProblem({ type: "image/gif", size: 10 }), "imageType");
  assert.equal(modelImageProblem({ type: "image/svg+xml", size: 10 }), "imageType");
  assert.equal(modelImageProblem({ type: "image/jpeg", size: MODEL_IMAGE_MAX_BYTES + 1 }), "imageSize");
  assert.equal(modelImageProblem({ type: "image/webp", size: 1000 }), null);
});

test("picture paths match the database rule", () => {
  const p = modelImagePath("0a1b2c3d-0000-4000-8000-000000000001", "image/jpeg", 1700000000000);
  assert.match(p, /^models\/[a-z0-9-]+\.(jpg|png|webp)$/);
  assert.ok(p.endsWith(".jpg"));
  assert.match(categoryImagePath("0a1b2c3d-0000-4000-8000-000000000001", "image/webp"), /^categories\/[a-z0-9-]+\.(jpg|png|webp)$/);
});

test("file contents must match the picture type", () => {
  assert.ok(looksLikeImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"));
  assert.ok(looksLikeImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]), "image/png"));
  assert.ok(looksLikeImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), "image/webp"));
  assert.ok(!looksLikeImage(new TextEncoder().encode("<svg onload=alert(1)>"), "image/png"));
});
