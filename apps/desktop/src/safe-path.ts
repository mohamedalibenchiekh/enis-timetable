import * as path from 'path';

const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * Resolve fixed child names under an application-owned base directory.
 * Segments are allowlisted so no caller can inject separators, absolute paths
 * or `..` segments. The resolved result must remain under the base directory.
 */
export function resolveUnder(baseDir: string, ...segments: string[]): string {
  if (
    typeof baseDir !== 'string' ||
    !baseDir ||
    !path.isAbsolute(baseDir) ||
    baseDir.includes('\u0000')
  ) {
    throw new Error('Dossier invalide');
  }

  const base = path.resolve(baseDir);
  const safeSegments = segments.map((segment) => {
    if (
      typeof segment !== 'string' ||
      !SAFE_SEGMENT.test(segment) ||
      segment === '.' ||
      segment === '..'
    ) {
      throw new Error('Dossier invalide');
    }
    return segment;
  });

  const target = path.resolve(base, ...safeSegments);
  const relative = path.relative(base, target);
  if (
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error('Dossier invalide');
  }
  return target;
}
