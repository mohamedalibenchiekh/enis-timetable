export interface ShellMeasurement {
  pageOverflow: boolean;
  filledPrimaries: string[];
}

export interface ActiveElement {
  tag: string;
  text: string;
  id: string | null;
  className: string;
}

export interface ShellKeyboardMeasurement {
  firstTab: ActiveElement | null;
  enter: { hash: string; targetFocused: boolean };
  shiftTab: ActiveElement | null;
  space: { target: (ActiveElement & { tabPresses: number }) | null; pressed: string | null };
  pass?: boolean;
}

export interface GridKeyboardMeasurement {
  tabStops: number;
  before: string | null;
  after: string | null;
  arrowMoved: boolean;
  focusVisible: boolean;
  escape: { dialogBeforeEscape: boolean; dialogClosed: boolean };
}

export interface CaptureReport {
  width: number;
  scheme: string;
  shell: Record<string, ShellMeasurement>;
  shellKeyboard: ShellKeyboardMeasurement | null;
  keyboard: GridKeyboardMeasurement | null;
}

export declare const SHELL_SCREEN_PATTERN: RegExp;
export declare function isShellScreen(screen: string): boolean;
export declare function shellScreenPass(screen: ShellMeasurement | null | undefined): boolean;
export declare function shellKeyboardPass(keyboard: ShellKeyboardMeasurement | null | undefined): boolean;
export declare function gridKeyboardPass(keyboard: GridKeyboardMeasurement | null | undefined): boolean;
export declare function collectReportFailures(reports: CaptureReport[]): string[];
