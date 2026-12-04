import { normalizeName } from './api';

export function validateProgramAliasName(value: string): string | null {
  if (value.length > 255) return 'Le nom ne peut pas dépasser 255 caractères.';
  if (/[\u0000-\u001f\u007f-\u009f]/u.test(value)) {
    return 'Le nom ne peut pas contenir de caractères de contrôle.';
  }
  return normalizeName(value) ? null : 'Le nom est invalide.';
}
