import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

const UNSAFE_NAME_CHARS = /[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/;

/** Validate the user-selected export directory before any file is written into it. */
export function assertSafeExportDirectory(dir: string): string {
  if (
    typeof dir !== 'string' ||
    !dir ||
    dir.includes('\u0000') ||
    !path.isAbsolute(dir) ||
    dir.split(/[\\/]/).includes('..')
  ) {
    throw new BadRequestException('Dossier invalide');
  }

  const resolved = path.resolve(dir);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new BadRequestException('Dossier invalide');
  }
  if (!stat.isDirectory()) throw new BadRequestException('Dossier invalide');
  return resolved;
}

/** Resolve a generated DOCX file name inside a validated export directory. */
export function resolveSafeExportFile(dir: string, fileName: string): string {
  const base = assertSafeExportDirectory(dir);
  if (
    typeof fileName !== 'string' ||
    !fileName ||
    fileName === '.' ||
    fileName === '..' ||
    path.isAbsolute(fileName) ||
    UNSAFE_NAME_CHARS.test(fileName) ||
    path.basename(fileName) !== fileName ||
    !fileName.endsWith('.docx')
  ) {
    throw new BadRequestException('Dossier invalide');
  }

  const target = path.resolve(base, fileName);
  if (path.dirname(target) !== base) throw new BadRequestException('Dossier invalide');

  // A pre-existing symlink would make writeFileSync follow it outside the folder.
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new BadRequestException('Dossier invalide');
  return target;
}
