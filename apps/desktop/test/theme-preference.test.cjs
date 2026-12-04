const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readThemePreference, writeThemePreference } = require('../dist/theme-preference.js');

test('theme preference persists under the stable user data directory', () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-theme-'));
  try {
    assert.equal(readThemePreference(userData), null);
    writeThemePreference(userData, 'dark');
    assert.equal(readThemePreference(userData), 'dark');
    writeThemePreference(userData, 'light');
    assert.equal(readThemePreference(userData), 'light');
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
  }
});

test('invalid theme data is ignored and invalid writes are rejected', () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-theme-'));
  try {
    fs.writeFileSync(path.join(userData, 'theme.json'), JSON.stringify({ theme: 'sepia' }));
    assert.equal(readThemePreference(userData), null);
    assert.throws(() => writeThemePreference(userData, 'sepia'), /Thème invalide/u);
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
  }
});