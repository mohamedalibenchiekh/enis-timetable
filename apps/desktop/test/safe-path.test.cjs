const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveUnder } = require('../dist/safe-path.js');

test('resolveUnder returns an absolute child path for fixed segments', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-safe-path-'));
  try {
    assert.equal(resolveUnder(base, 'state.json'), path.join(path.resolve(base), 'state.json'));
    assert.equal(
      resolveUnder(base, 'pgdata', 'PG_VERSION'),
      path.join(path.resolve(base), 'pgdata', 'PG_VERSION'),
    );
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('resolveUnder rejects parent segments and absolute segments', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-safe-path-'));
  try {
    assert.throws(() => resolveUnder(base, '..', 'secret.txt'), /Dossier invalide/);
    assert.throws(() => resolveUnder(base, 'sub', '..', 'secret.txt'), /Dossier invalide/);
    assert.throws(() => resolveUnder(base, '/etc/passwd'), /Dossier invalide/);
    assert.throws(() => resolveUnder(base, 'C:\\secret.txt'), /Dossier invalide/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('resolveUnder rejects separators, control characters and relative bases', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-safe-path-'));
  try {
    assert.throws(() => resolveUnder(base, 'sub/secret.txt'), /Dossier invalide/);
    assert.throws(() => resolveUnder(base, 'sub\\secret.txt'), /Dossier invalide/);
    assert.throws(() => resolveUnder(base, 'secret\u0000.txt'), /Dossier invalide/);
    assert.throws(() => resolveUnder('relative-base', 'state.json'), /Dossier invalide/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('resolveUnder rejects existing symlink components', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-safe-path-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-safe-outside-'));
  const link = path.join(base, 'link');
  const nestedDir = path.join(base, 'sub');
  const nestedLink = path.join(nestedDir, 'link');
  try {
    fs.symlinkSync(outside, link, 'dir');
    fs.mkdirSync(nestedDir);
    fs.symlinkSync(outside, nestedLink, 'dir');
  } catch {
    fs.rmSync(outside, { recursive: true, force: true });
    fs.rmSync(base, { recursive: true, force: true });
    return;
  }
  try {
    assert.throws(() => resolveUnder(base, 'link'), /Dossier invalide/);
    assert.throws(() => resolveUnder(base, 'sub', 'link'), /Dossier invalide/);
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
    fs.rmSync(base, { recursive: true, force: true });
  }
});
