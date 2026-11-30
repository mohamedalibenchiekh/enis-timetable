// Every Masters capture (08*) is component-owned, including its import step tabs.
export const SHELL_SCREEN_PATTERN = /(?:-0[1-7]-.*|-09-backups)\.png$/;

export function isShellScreen(screen) {
  return SHELL_SCREEN_PATTERN.test(screen);
}

export function shellScreenPass(screen) {
  return Boolean(screen && !screen.pageOverflow && screen.filledPrimaries?.length === 1);
}

export function shellKeyboardPass(keyboard) {
  return Boolean(
    keyboard?.firstTab?.className?.includes('skip-link') &&
    keyboard?.enter?.hash === '#contenu' &&
    keyboard?.enter?.targetFocused &&
    keyboard?.shiftTab?.tag === 'a' &&
    keyboard?.shiftTab?.text === 'Nouveautés' &&
    keyboard?.shiftTab?.className?.includes('link') &&
    keyboard?.space?.target?.text === 'Changements' &&
    keyboard?.space?.pressed === 'true',
  );
}

export function gridKeyboardPass(keyboard) {
  return Boolean(
    keyboard?.tabStops > 0 &&
    keyboard?.arrowMoved &&
    keyboard?.focusVisible &&
    keyboard?.escape?.dialogBeforeEscape &&
    keyboard?.escape?.dialogClosed,
  );
}

export function collectReportFailures(reports) {
  const failures = [];
  for (const report of reports) {
    const prefix = `${report.width}-${report.scheme}`;
    for (const [screen, measurement] of Object.entries(report.shell ?? {})) {
      if (!isShellScreen(screen) || shellScreenPass(measurement)) continue;
      failures.push(`${prefix} ${screen}: overflow=${measurement.pageOverflow}, primaires=${measurement.filledPrimaries?.join(' | ') || 'aucune'}`);
    }
    if (!shellKeyboardPass(report.shellKeyboard)) {
      failures.push(`${prefix}: keyboard (${JSON.stringify(report.shellKeyboard)})`);
    }
    if (!gridKeyboardPass(report.keyboard)) {
      failures.push(`${prefix}: grid keyboard (${JSON.stringify(report.keyboard)})`);
    }
  }
  return failures;
}
