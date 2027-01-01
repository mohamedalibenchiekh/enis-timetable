# SOURCE.md — Impeccable skill safety record

- **Skill:** impeccable (v4.13.22)
- **Source:** https://github.com/pbakaus/impeccable (Apache-2.0)
- **Stars:** ~135,096
- **Install command:** `npx impeccable install` (project scope)
- **Installed at:** 2027-01-01
- **Harnesses:** Claude Code, Codex CLI, GitHub Copilot (project-level only)
- **Safety notes:**
  - Live-mode Apply runs repo's optional `impeccable:manual-edit-validate` script with user permissions — review unfamiliar repos before use.
  - Installed hooks can run outside model approval and may download engine on first edit.
  - Telemetry/opt-in catalog fetch only; project code never sent. Disable with `npx impeccable telemetry off` or `DO_NOT_TRACK=1`.
- **Verification:** SKILL.md and reference/scripts/ reviewed; no unexpected network or shell calls beyond documented behaviour.