import * as fs from 'fs';
import * as path from 'path';
import { resolveUnder } from './safe-path';

export type ThemePreference = 'light' | 'dark';

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark';
}

function preferencePath(userDataPath: string): string {
  return resolveUnder(userDataPath, 'theme.json');
}

export function readThemePreference(userDataPath: string): ThemePreference | null {
  try {
    const stored = JSON.parse(fs.readFileSync(preferencePath(userDataPath), 'utf8')) as { theme?: unknown };
    return isThemePreference(stored.theme) ? stored.theme : null;
  } catch {
    return null;
  }
}

export function writeThemePreference(userDataPath: string, theme: ThemePreference): void {
  if (!isThemePreference(theme)) throw new Error('Thème invalide.');
  const filePath = preferencePath(userDataPath);
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify({ theme }), 'utf8');
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    fs.rmSync(temporaryPath, { force: true });
    throw error;
  }
}