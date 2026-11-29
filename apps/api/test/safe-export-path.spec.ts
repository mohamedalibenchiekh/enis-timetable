import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertSafeExportDirectory,
  publishExportsSafely,
  resolveSafeExportFile,
} from '../src/timetables/safe-export-path.js';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'enis-safe-export-'));
}

describe('export folder path validation', () => {
  it('accepts a real absolute directory without parent segments', () => {
    const dir = tempDir();
    try {
      expect(assertSafeExportDirectory(dir)).toBe(fs.realpathSync(dir));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects relative directories and parent segments', () => {
    const dir = tempDir();
    try {
      expect(() => assertSafeExportDirectory('relative-folder')).toThrow();
      expect(() => assertSafeExportDirectory(`${dir}${path.sep}..${path.sep}${path.basename(dir)}`)).toThrow();
      expect(() => assertSafeExportDirectory(`${os.tmpdir()}/..\\escape`)).toThrow();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects missing directories', () => {
    expect(() => assertSafeExportDirectory(path.join(os.tmpdir(), 'does-not-exist-enis'))).toThrow();
  });

  it('rejects an export directory reached through a symlink', () => {
    const realDir = tempDir();
    const link = path.join(os.tmpdir(), `enis-export-link-${Date.now()}`);
    try {
      fs.symlinkSync(realDir, link, 'dir');
    } catch {
      fs.unlinkSync(link);
      fs.rmSync(realDir, { recursive: true, force: true });
      return;
    }
    try {
      expect(() => assertSafeExportDirectory(link)).toThrow();
    } finally {
      fs.unlinkSync(link);
      fs.rmSync(realDir, { recursive: true, force: true });
    }
  });

  it('resolves a plain DOCX file name inside the base directory', () => {
    const dir = tempDir();
    try {
      expect(resolveSafeExportFile(dir, 'Lundi.docx')).toBe(path.join(fs.realpathSync(dir), 'Lundi.docx'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(['CON.docx', 'nul.docx', 'COM1.docx', 'LPT9.docx', 'CONIN$.docx'])(
    'rejects the Windows reserved device name %j',
    (fileName) => {
      const dir = tempDir();
      try {
        expect(() => resolveSafeExportFile(dir, fileName)).toThrow();
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it.each([
    '../secret.docx',
    '..\\secret.docx',
    '/etc/secret.docx',
    'C:\\secret.docx',
    'sub/Lundi.docx',
    'sub\\Lundi.docx',
    '',
    '.',
    '..',
    'Lundi\u0000.docx',
    'Lundi:secret.docx',
    'Lundi.txt',
  ])('rejects unsafe file name %j', (fileName) => {
    const dir = tempDir();
    try {
      expect(() => resolveSafeExportFile(dir, fileName)).toThrow();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('safe export publishing', () => {
  it('replaces a symlink target without following it', () => {
    const dir = tempDir();
    const outside = path.join(dir, 'outside.docx');
    const target = path.join(dir, 'Lundi.docx');
    fs.writeFileSync(outside, 'secret');
    try {
      fs.symlinkSync(outside, target, 'file');
    } catch {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    }
    try {
      publishExportsSafely(dir, [{ fileName: 'Lundi.docx', buffer: Buffer.from('new') }]);
      expect(fs.readFileSync(outside, 'utf8')).toBe('secret');
      expect(fs.lstatSync(target).isSymbolicLink()).toBe(false);
      expect(fs.readFileSync(target, 'utf8')).toBe('new');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not modify a hard-linked file when replacing a target', () => {
    const dir = tempDir();
    const outside = path.join(dir, 'outside.docx');
    const target = path.join(dir, 'Lundi.docx');
    fs.writeFileSync(outside, 'secret');
    try {
      fs.linkSync(outside, target);
    } catch {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    }
    try {
      publishExportsSafely(dir, [{ fileName: 'Lundi.docx', buffer: Buffer.from('new') }]);
      expect(fs.readFileSync(outside, 'utf8')).toBe('secret');
      expect(fs.readFileSync(target, 'utf8')).toBe('new');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('validates every target before writing any staged file', () => {
    const dir = tempDir();
    try {
      expect(() => publishExportsSafely(dir, [
        { fileName: 'Lundi.docx', buffer: Buffer.from('new') },
        { fileName: '../Secret.docx', buffer: Buffer.from('bad') },
      ])).toThrow();
      expect(fs.readdirSync(dir)).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('restores original files when publishing fails', () => {
    const dir = tempDir();
    const first = path.join(dir, 'Lundi.docx');
    const second = path.join(dir, 'Mardi.docx');
    fs.writeFileSync(first, 'old1');
    fs.writeFileSync(second, 'old2');
    const rename = fs.renameSync;
    let calls = 0;
    try {
      expect(() => publishExportsSafely(dir, [
        { fileName: 'Lundi.docx', buffer: Buffer.from('new1') },
        { fileName: 'Mardi.docx', buffer: Buffer.from('new2') },
      ], {
        renameFile: (source, destination) => {
          calls++;
          if (calls === 3) throw new Error('publication interrompue');
          rename(source, destination);
        },
      })).toThrow('publication interrompue');
      expect(fs.readFileSync(first, 'utf8')).toBe('old1');
      expect(fs.readFileSync(second, 'utf8')).toBe('old2');
      expect(fs.readdirSync(dir).sort()).toEqual(['Lundi.docx', 'Mardi.docx']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
