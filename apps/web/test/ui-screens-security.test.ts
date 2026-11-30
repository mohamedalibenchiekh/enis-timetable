import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = fs.readFileSync(path.resolve(__dirname, '../../../scripts/ui-screens.mjs'), 'utf8');

describe('ui screenshot script', () => {
  it('builds fixture markup without HTML injection sinks', () => {
    expect(source).not.toMatch(/\b(?:innerHTML|outerHTML|document\.write)\b/);
  });

  it('reports missing required M8 surfaces instead of silently dropping them', () => {
    expect(source).not.toMatch(/colors\.map\(\[name, el\]\) => read\(name, el\)\)\.filter\(Boolean\)/u);
    expect(source).toMatch(/missing:\s*true/u);
    expect(source).toMatch(/requiredNames\.includes\(name\)/u);
  });

  it('stops a started database when creation fails before the outer cleanup can see it', () => {
    expect(source).toMatch(/postgres = pg;\s*try \{\s*await pg\.start\(\);\s*await pg\.createDatabase\(dbName\);\s*\}\s*catch \(error\) \{[\s\S]*?await pg\.stop\(\)/u);
  });

  it('fails the command when shell, keyboard or grid assertions fail', () => {
    expect(source).toMatch(/collectReportFailures\(contrastReports\)/u);
    expect(source).toMatch(/if \(missing\.length \|\| uiFailures\.length\) throw new Error/u);
  });
});
