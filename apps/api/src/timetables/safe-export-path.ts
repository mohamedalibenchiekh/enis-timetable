import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

const UNSAFE_NAME_CHARS = /[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/;
const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9]|lpt[1-9])(?:\.|$)/i;
const DIRECTORY_FLAGS = fs.constants.O_RDONLY
  | (fs.constants.O_DIRECTORY ?? 0)
  | (fs.constants.O_NOFOLLOW ?? 0);
const STAGED_FILE_FLAGS = fs.constants.O_WRONLY
  | fs.constants.O_CREAT
  | fs.constants.O_EXCL
  | (fs.constants.O_NOFOLLOW ?? 0);

export interface ExportFileToWrite {
  fileName: string;
  buffer: Buffer;
}

export interface SafePublishOptions {
  /** Override for rollback tests; production publishes with fs.renameSync. */
  renameFile?: (source: string, destination: string) => void;
}

function invalid(): BadRequestException {
  return new BadRequestException('Dossier invalide');
}

function sameDirectory(opened: fs.Stats, current: fs.Stats): boolean {
  return opened.dev === current.dev && opened.ino === current.ino;
}

/** Open the export directory without following a symlink placed at the base path. */
function openSafeDirectory(dir: string): number {
  const fd = fs.openSync(dir, DIRECTORY_FLAGS);
  try {
    const opened = fs.fstatSync(fd);
    const current = fs.lstatSync(dir);
    if (!opened.isDirectory() || current.isSymbolicLink() || !sameDirectory(opened, current)) {
      throw invalid();
    }
    return fd;
  } catch (error) {
    fs.closeSync(fd);
    throw error;
  }
}

function assertSameDirectory(fd: number, dir: string): void {
  const current = fs.lstatSync(dir);
  if (current.isSymbolicLink() || !sameDirectory(fs.fstatSync(fd), current)) throw invalid();
}

/** Validate the user-selected export directory before any file is written into it. */
export function assertSafeExportDirectory(dir: string): string {
  if (
    typeof dir !== 'string' ||
    !dir ||
    dir.includes('\u0000') ||
    !path.isAbsolute(dir) ||
    dir.split(/[\\/]/).includes('..')
  ) {
    throw invalid();
  }

  const lexical = path.resolve(dir);
  const fd = openSafeDirectory(lexical);
  try {
    const real = fs.realpathSync(lexical);
    if (!fs.statSync(real).isDirectory() || !sameDirectory(fs.fstatSync(fd), fs.statSync(real))) {
      throw invalid();
    }
    return real;
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw invalid();
  } finally {
    fs.closeSync(fd);
  }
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
    !fileName.endsWith('.docx') ||
    WINDOWS_RESERVED_NAME.test(fileName)
  ) {
    throw invalid();
  }

  const target = path.resolve(base, fileName);
  if (path.dirname(target) !== base) throw invalid();
  return target;
}

function removeEntry(target: string): void {
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (!stat) return;
  if (stat.isDirectory() && !stat.isSymbolicLink()) {
    fs.rmSync(target, { recursive: true, force: true });
  } else {
    fs.unlinkSync(target);
  }
}

/**
 * Stage every generated DOCX first, then publish by rename so a swapped symlink
 * or a hard-linked destination cannot redirect a write outside the folder.
 */
export function publishExportsSafely(
  dir: string,
  files: readonly ExportFileToWrite[],
  options: SafePublishOptions = {},
): string[] {
  const base = assertSafeExportDirectory(dir);
  const entries = files.map((file) => ({
    fileName: file.fileName,
    buffer: file.buffer,
    target: resolveSafeExportFile(base, file.fileName),
  }));
  if (new Set(entries.map((entry) => entry.target)).size !== entries.length) throw invalid();

  const rename = options.renameFile ?? fs.renameSync;
  const dirFd = openSafeDirectory(base);
  let stagingFd: number | undefined;
  let staging: string | undefined;
  let keepStaging = false;
  const stagedFiles: { path: string; target: string }[] = [];
  const originals: { path: string; target: string }[] = [];
  const published: string[] = [];

  try {
    staging = fs.mkdtempSync(path.join(base, '.enis-export-'));
    stagingFd = openSafeDirectory(staging);
    entries.forEach((entry, index) => {
      assertSameDirectory(dirFd, base);
      assertSameDirectory(stagingFd!, staging!);
      const staged = path.join(staging!, `file-${index}`);
      const fd = fs.openSync(staged, STAGED_FILE_FLAGS, 0o600);
      try {
        let offset = 0;
        while (offset < entry.buffer.length) {
          offset += fs.writeSync(fd, entry.buffer, offset, entry.buffer.length - offset);
        }
      } finally {
        fs.closeSync(fd);
      }
      stagedFiles.push({ path: staged, target: entry.target });
    });

    entries.forEach((entry, index) => {
      assertSameDirectory(dirFd, base);
      if (!fs.lstatSync(entry.target, { throwIfNoEntry: false })) return;
      const original = path.join(staging!, `original-${index}`);
      rename(entry.target, original);
      originals.push({ path: original, target: entry.target });
    });

    for (const staged of stagedFiles) {
      assertSameDirectory(dirFd, base);
      rename(staged.path, staged.target);
      published.push(staged.target);
    }
    assertSameDirectory(dirFd, base);
    return published;
  } catch (error) {
    try {
      assertSameDirectory(dirFd, base);
    } catch {
      // The directory handle no longer matches the path; keep staged originals for manual recovery.
      keepStaging = true;
      throw error;
    }
    for (const target of published.reverse()) {
      try {
        removeEntry(target);
      } catch {
        keepStaging = true;
      }
    }
    for (const original of originals.reverse()) {
      try {
        removeEntry(original.target);
        fs.renameSync(original.path, original.target);
      } catch {
        keepStaging = true;
      }
    }
    throw error;
  } finally {
    if (stagingFd !== undefined) fs.closeSync(stagingFd);
    if (staging && !keepStaging) {
      try {
        fs.rmSync(staging, { recursive: true, force: true });
      } catch {
        // Staged files are copies; a leftover temporary folder is harmless.
      }
    }
    fs.closeSync(dirFd);
  }
}
