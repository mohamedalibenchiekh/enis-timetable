const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { backupBeforeUpgrade } = require('../dist/backup.js');

test('backup retention skips invalid backup directory names', () => {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-backup-test-'));
  const backups = path.join(userDataPath, 'backups');
  const now = new Date('2026-01-01T00:00:00.000Z');
  const names = [
    'database-old-20250101T000000000Z',
    'database-old-20250201T000000000Z',
    'database-old-20250301T000000000Z',
    'database-old!bad-20250401T000000000Z',
  ];

  try {
    fs.mkdirSync(path.join(userDataPath, 'database'));
    fs.writeFileSync(path.join(userDataPath, 'database', 'data'), 'data');
    fs.writeFileSync(path.join(userDataPath, 'state.json'), JSON.stringify({ version: '0.9.0' }));
    fs.mkdirSync(backups);
    names.forEach((name, index) => {
      const fullPath = path.join(backups, name);
      fs.mkdirSync(fullPath);
      const mtime = new Date(Date.UTC(2025, index, 1)).getTime();
      fs.utimesSync(fullPath, mtime / 1000, mtime / 1000);
    });

    const result = backupBeforeUpgrade(userDataPath, '1.0.0', () => {}, {
      now: () => now,
      copyDirectory: () => {},
    });

    assert.equal(result.warning, undefined);
    assert.ok(result.backupPath);
    assert.equal(fs.existsSync(path.join(backups, names[0])), false);
    assert.equal(fs.existsSync(path.join(backups, names[1])), false);
    assert.equal(fs.existsSync(path.join(backups, names[2])), true);
    assert.equal(fs.existsSync(path.join(backups, names[3])), true);
  } finally {
    fs.rmSync(userDataPath, { recursive: true, force: true });
  }
});
