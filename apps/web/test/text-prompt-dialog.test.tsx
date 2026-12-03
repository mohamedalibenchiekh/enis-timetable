import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TextPromptDialog } from '../components/TextPromptDialog';

function DialogHarness({ onSubmit, onCancel }: {
  onSubmit: (value: string) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Ouvrir</button>
      <TextPromptDialog
        open={open}
        title="Modifier le libellé"
        label="Libellé"
        defaultValue="Valeur initiale"
        validate={(value) => value === 'incorrect' ? 'Cette valeur est refusée.' : null}
        onSubmit={async (value) => {
          await onSubmit(value);
          setOpen(false);
        }}
        onCancel={() => {
          onCancel();
          setOpen(false);
        }}
      />
    </>
  );
}

describe('TextPromptDialog', () => {
  it('prefills the labelled field, validates inline, submits Enter and traps focus', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<DialogHarness onSubmit={onSubmit} onCancel={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Ouvrir' });
    await user.click(trigger);

    const input = await screen.findByRole('textbox', { name: 'Libellé' });
    expect((input as HTMLInputElement).value).toBe('Valeur initiale');
    expect(document.activeElement).toBe(input);
    trigger.focus();
    expect(document.activeElement).toBe(input);

    await user.clear(input);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('alert').textContent).toBe('Saisissez une valeur.');
    expect(input.getAttribute('aria-invalid')).toBe('true');

    await user.type(input, 'incorrect');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('alert').textContent).toBe('Cette valeur est refusée.');
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, '  Valeur correcte  ');
    await user.keyboard('{Shift>}{Tab}{/Shift}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Enregistrer' }));
    await user.keyboard('{Tab}');
    expect(document.activeElement).toBe(input);

    await user.keyboard('{Enter}');
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('Valeur correcte'));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('cancels with Escape without submitting and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    render(<DialogHarness onSubmit={onSubmit} onCancel={onCancel} />);
    const trigger = screen.getByRole('button', { name: 'Ouvrir' });
    await user.click(trigger);
    await screen.findByRole('dialog', { name: 'Modifier le libellé' });

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it.each(['Annuler', 'backdrop'] as const)('cancels with %s without submitting and restores focus', async (target) => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    render(<DialogHarness onSubmit={onSubmit} onCancel={onCancel} />);
    const trigger = screen.getByRole('button', { name: 'Ouvrir' });
    await user.click(trigger);
    await screen.findByRole('dialog', { name: 'Modifier le libellé' });

    if (target === 'Annuler') {
      await user.click(screen.getByRole('button', { name: 'Annuler' }));
    } else {
      await user.click(screen.getByRole('dialog').parentElement!);
    }

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it('restores the default value when reopened after editing and canceling', async () => {
    const user = userEvent.setup();
    render(<DialogHarness onSubmit={vi.fn()} onCancel={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Ouvrir' });
    await user.click(trigger);
    const input = await screen.findByRole('textbox', { name: 'Libellé' });
    await user.clear(input);
    await user.type(input, 'Valeur modifiée');
    await user.click(screen.getByRole('button', { name: 'Annuler' }));

    await user.click(trigger);
    const reopened = await screen.findByRole('textbox', { name: 'Libellé' });
    expect((reopened as HTMLInputElement).value).toBe('Valeur initiale');
  });

  it('shows rejected submissions inline and keeps the dialog enabled for retry', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockRejectedValue(new Error('Enregistrement impossible.'));
    render(<DialogHarness onSubmit={onSubmit} onCancel={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Ouvrir' }));
    const input = await screen.findByRole('textbox', { name: 'Libellé' });
    await user.clear(input);
    await user.type(input, 'Valeur à conserver');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Enregistrement impossible.');
    expect(screen.getByRole('dialog')).not.toBeNull();
    expect(input).toHaveProperty('disabled', false);
    expect(input).toHaveProperty('value', 'Valeur à conserver');
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('handles a synchronous submit exception without locking cancellation', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(() => { throw new Error('Erreur synchrone.'); });
    const onCancel = vi.fn();
    render(<DialogHarness onSubmit={onSubmit} onCancel={onCancel} />);
    await user.click(screen.getByRole('button', { name: 'Ouvrir' }));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Erreur synchrone.');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
