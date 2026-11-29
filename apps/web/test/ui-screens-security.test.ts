import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = fs.readFileSync(path.resolve(__dirname, '../../../scripts/ui-screens.mjs'), 'utf8');

describe('ui screenshot script', () => {
  it('builds fixture markup without HTML injection sinks', () => {
    expect(source).not.toMatch(/\b(?:innerHTML|outerHTML|document\.write)\b/);
  });
});
