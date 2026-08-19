import { describe, expect, it } from "vitest";
import {
  imageAttachmentName,
  isSupportedImagePath,
  normalizeImagePaths,
} from "./image-attachments";

describe("image attachments", () => {
  it("accepts the image formats supported by codex-core across platforms", () => {
    expect(isSupportedImagePath("/tmp/screenshot.PNG")).toBe(true);
    expect(isSupportedImagePath("C:\\Users\\dev\\photo.JpEg")).toBe(true);
    expect(isSupportedImagePath("/tmp/animation.gif")).toBe(true);
    expect(isSupportedImagePath("/tmp/image.webp")).toBe(true);
    expect(isSupportedImagePath("/tmp/vector.svg")).toBe(false);
    expect(isSupportedImagePath("/tmp/no-extension")).toBe(false);
  });

  it("filters unsupported paths and removes duplicates without reordering", () => {
    expect(normalizeImagePaths([
      "/tmp/one.png",
      "/tmp/readme.txt",
      "/tmp/one.png",
      "C:\\tmp\\two.jpg",
    ])).toEqual(["/tmp/one.png", "C:\\tmp\\two.jpg"]);
  });

  it("extracts display names from POSIX and Windows paths", () => {
    expect(imageAttachmentName("/tmp/screens/one.png")).toBe("one.png");
    expect(imageAttachmentName("C:\\tmp\\two.jpg")).toBe("two.jpg");
  });
});
