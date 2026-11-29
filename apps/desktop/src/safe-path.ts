import * as fs from 'fs';
import * as path from 'path';

const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

function invalid(): Error {
  return new Error('Dossier invalide');
}

function escapes(base: string, target: string): boolean {
  const relative = path.relative(base, target);
  return relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
}

/** Reject symlinks in the existing components between an app-owned base and its child. */
function assertNoSymlinkEscape(base: string, target: string): void {
  const baseStat = fs.lstatSync(base, { throwIfNoEntry: false });
  if (!baseStat) return;
  if (baseStat.isSymbolicLink() || !baseStat.isDirectory()) throw invalid();

  let realBase: string;
  try {
    realBase = fs.realpathSync(base);
  } catch {
    throw invalid();
  }

  let current = base;
  let deepestExisting = base;
  for (const segment of path.relative(base, target).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!stat) continue;
    if (stat.isSymbolicLink()) throw invalid();
    deepestExisting = current;
  }
  if (escapes(realBase, fs.realpathSync(deepestExisting))) throw invalid();
}

/**
 * Resolve fixed child names under an application-owned base directory.
 * Segments are allowlisted so no caller can inject separators, absolute paths
 * or `..` segments. Existing components are checked for symlinks before use.
 */
export function resolveUnder(baseDir: string, ...segments: string[]): string {
  if (
    typeof baseDir !== 'string' ||
    !baseDir ||
    !path.isAbsolute(baseDir) ||
    baseDir.includes('\u0000')
  ) {
    throw invalid();
  }

  const base = path.resolve(baseDir);
  const safeSegments = segments.map((segment) => {
    if (
      typeof segment !== 'string' ||
      !SAFE_SEGMENT.test(segment) ||
      segment === '.' ||
      segment === '..'
    ) {
      throw invalid();
    }
    return segment;
  });

  const target = path.resolve(base, ...safeSegments);
  if (escapes(base, target)) throw invalid();
  assertNoSymlinkEscape(base, target);
  return target;
}
