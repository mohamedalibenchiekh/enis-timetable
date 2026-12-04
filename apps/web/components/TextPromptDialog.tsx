'use client';

import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface TextPromptDialogProps {
  /** Whether the dialog is mounted and visible. */
  open: boolean;
  /** Accessible dialog title. */
  title: string;
  /** Visible label for the single text field. */
  label: string;
  /** Optional helper text shown under the title. */
  description?: string;
  /** Value pre-filled when the dialog opens. */
  defaultValue?: string;
  /** Change to reset the field while keeping the dialog open. */
  resetKey?: string | number;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /**
   * Extra validation run after trimming. Return an error message to block
   * submission, or null when the value is valid. Empty values are always
   * rejected before this runs.
   */
  validate?: (value: string) => string | null;
  /** Called with the trimmed value after validation succeeds. */
  onSubmit: (value: string) => void | Promise<void>;
  /** Called on Annuler, Escape or a click on the backdrop. Must not save. */
  onCancel: () => void;
}

/**
 * Reusable accessible text entry for Electron, where native prompt dialogs
 * are unsupported.
 *
 * The dialog focuses and selects the input on open, traps Tab inside the
 * panel, submits with Enter, cancels with Escape and returns focus to the
 * element that opened it.
 */
export function TextPromptDialog({
  open,
  title,
  label,
  description,
  defaultValue = '',
  resetKey,
  placeholder,
  confirmLabel = 'Enregistrer',
  cancelLabel = 'Annuler',
  validate,
  onSubmit,
  onCancel,
}: TextPromptDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const errorId = useId();
  const inputId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const cancelRef = useRef(onCancel);
  const submittingRef = useRef(false);
  const [value, setValue] = useState(defaultValue);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    cancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    restoreFocusRef.current = previous instanceof HTMLElement ? previous : null;

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!submittingRef.current) cancelRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (!focusable?.length) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialogRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (document.activeElement === dialogRef.current) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const handleFocusIn = (event: globalThis.FocusEvent) => {
      if (event.target instanceof Node && !dialogRef.current?.contains(event.target)) {
        inputRef.current?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
      const previousElement = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (previousElement?.isConnected) previousElement.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setValue(defaultValue);
    setError(null);
    setSubmitting(false);
    submittingRef.current = false;
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [defaultValue, open, resetKey]);

  if (!open) return null;

  const change = (next: string) => {
    setValue(next);
    if (error) {
      const trimmed = next.trim();
      setError(trimmed ? validate?.(trimmed) ?? null : null);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const trimmed = value.trim();
    if (!trimmed) {
      setError('Saisissez une valeur.');
      inputRef.current?.focus();
      return;
    }
    const nextError = validate?.(trimmed) ?? null;
    if (nextError) {
      setError(nextError);
      inputRef.current?.focus();
      return;
    }
    setSubmitting(true);
    submittingRef.current = true;
    void Promise.resolve().then(() => onSubmit(trimmed)).then(
      () => {
        setSubmitting(false);
        submittingRef.current = false;
      },
      (reason: unknown) => {
        setError(reason instanceof Error ? reason.message : 'Enregistrement impossible.');
        setSubmitting(false);
        submittingRef.current = false;
      },
    );
  };

  return createPortal(
    <div
      className="prompt-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submittingRef.current) cancelRef.current();
      }}
    >
      <div
        ref={dialogRef}
        className="prompt-panel"
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
      >
        <form onSubmit={submit} noValidate>
          <h2 id={titleId} className="prompt-title">{title}</h2>
          {description && (
            <p id={descriptionId} className="prompt-description">{description}</p>
          )}
          <div className="prompt-field">
            <label htmlFor={inputId}>{label}</label>
            <input
              ref={inputRef}
              id={inputId}
              className="text"
              type="text"
              name="text-prompt-value"
              autoComplete="off"
              value={value}
              placeholder={placeholder}
              required
              disabled={submitting}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => change(event.target.value)}
            />
            {error && (
              <p id={errorId} className="prompt-error" role="alert">{error}</p>
            )}
          </div>
          <div className="prompt-actions">
            <button type="button" onClick={() => cancelRef.current()} disabled={submitting}>
              {cancelLabel}
            </button>
            <button type="submit" className="primary" disabled={submitting}>
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
