export const SUPPORTED_IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp"] as const;

const supportedExtensions = new Set<string>(SUPPORTED_IMAGE_EXTENSIONS);

export function imageAttachmentName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function isSupportedImagePath(path: string): boolean {
  const name = imageAttachmentName(path);
  const separator = name.lastIndexOf(".");
  if (separator < 0 || separator === name.length - 1) return false;
  return supportedExtensions.has(name.slice(separator + 1).toLowerCase());
}

export function normalizeImagePaths(paths: readonly string[]): string[] {
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const path of paths) {
    if (!isSupportedImagePath(path) || seen.has(path)) continue;
    seen.add(path);
    normalized.push(path);
  }
  return normalized;
}
