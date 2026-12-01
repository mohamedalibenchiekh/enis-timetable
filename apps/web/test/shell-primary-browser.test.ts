import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(__dirname, '../app/globals.css'), 'utf8');

type Style = { background: string; color: string; border: string };

async function readStyles(formMarkup: string) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' });
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body>
      <main class="main">
        <div class="titlebar">
          <a class="btn primary" href="#">Télécharger le document du jour</a>
        </div>
        <button class="secondary" data-reference="secondary">Référence secondaire</button>
        <button class="btn primary" data-reference="primary">Référence primaire</button>
        ${formMarkup}
        <button class="link" data-reference="link">Aide</button>
        <button class="link danger" data-reference="danger">Supprimer</button>
      </main>
    </body></html>`);
    const styles = await page.evaluate(() => {
      const read = (selector: string): Style | null => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const computed = getComputedStyle(element);
        return { background: computed.backgroundColor, color: computed.color, border: computed.borderColor };
      };
      return {
        download: read('.titlebar > .btn.primary'),
        primary: read('[data-reference="primary"]'),
        secondary: read('[data-reference="secondary"]'),
        save: read('.names-savebar .btn.primary, .options .btn.primary'),
        link: read('[data-reference="link"]'),
        danger: read('[data-reference="danger"]'),
      };
    });
    await page.locator('[data-reference="danger"]').hover();
    await page.waitForTimeout(250);
    const dangerHover = await page.evaluate(() => {
      const element = document.querySelector('[data-reference="danger"]');
      const computed = getComputedStyle(element as Element);
      return { background: computed.backgroundColor, color: computed.color };
    });
    return { ...styles, dangerHover };
  } finally {
    await browser.close();
  }
}

describe('shell primary emphasis in a real browser', () => {
  it('keeps the download filled when no form owns the screen', async () => {
    const styles = await readStyles('');
    expect(styles.download).toEqual(styles.primary);
    expect(styles.download).not.toEqual(styles.secondary);
  });

  it.each([
    ['names', '<div class="names-savebar"><button class="btn primary">Enregistrer</button></div>'],
    ['options', '<div class="options"><button class="btn primary">Enregistrer</button></div>'],
  ])('demotes the download while the %s form owns the screen', async (_name, formMarkup) => {
    const styles = await readStyles(formMarkup);
    expect(styles.download).toEqual(styles.secondary);
    expect(styles.download).not.toEqual(styles.primary);
    expect(styles.save).toEqual(styles.primary);
  });

  it('keeps destructive links destructive on hover', async () => {
    const styles = await readStyles('');
    expect(styles.dangerHover.color).toBe(styles.danger?.color);
    expect(styles.dangerHover.color).not.toBe(styles.link?.color);
    expect(styles.dangerHover.background).toBe(styles.secondary?.background);
  });
}, 60_000);
