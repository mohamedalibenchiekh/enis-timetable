import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertSafeExportDirectory, resolveSafeExportFile } from '../src/timetables/safe-export-path.js';

describe('export folder path validation', () => {
  it('accepts a real absolute directory without parent segments', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-safe-export-'));
    try {
      expect(assertSafeExportDirectory(dir)).toBe(path.resolve(dir));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects relative directories and parent segments', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-safe-export-'));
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

  it('resolves a plain DOCX file name inside the base directory', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-safe-export-'));
    try {
      expect(resolveSafeExportFile(dir, 'Lundi.docx')).toBe(path.join(path.resolve(dir), 'Lundi.docx'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects a DOCX name that is a symlink to another file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-safe-export-'));
    const outside = path.join(dir, 'outside.docx');
    fs.writeFileSync(outside, 'secret');
    try {
      fs.symlinkSync(outside, path.join(dir, 'Lundi.docx'), 'file');
    } catch {
      // Windows may require developer mode for file symlinks; the name checks above still apply.
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    }
    try {
      expect(() => resolveSafeExportFile(dir, 'Lundi.docx')).toThrow();
      expect(fs.readFileSync(outside, 'utf8')).toBe('secret');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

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
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-safe-export-'));
    try {
      expect(() => resolveSafeExportFile(dir, fileName)).toThrow();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
