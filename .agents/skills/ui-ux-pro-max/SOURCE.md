# Source and safety record — ui-ux-pro-max

## Provenance

- Upstream: <https://github.com/nextlevelbuilder/ui-ux-pro-max-skill>
- Pinned commit: `75992e4c0a8873bf6c502fde80b1be6050f93a8a`
- Upstream skill path: `.claude/skills/ui-ux-pro-max/`
- Installed path: `.agents/skills/ui-ux-pro-max/`
- Version: no version field in `SKILL.md`; the snapshot is identified by the pinned commit above.
- License: MIT, Copyright (c) 2024 Next Level Builder. The upstream `LICENSE` is copied next to `SKILL.md`.
- Installation method: reviewed files copied from a pinned clone. No global npm install and no `uipro init` were run.

## Local corrections (2026-11-28)

After the pinned copy was vendored, local corrections were applied to the vendored files (chart/icon data, contrast values, token output columns, and documentation wording) in response to review findings. The pinned commit above remains the upstream provenance; the corrected files are no longer byte-identical to that commit.

## Files vendored

- `SKILL.md`, `LICENSE`, `SOURCE.md`
- `references/pro-rules.md`, `references/quick-reference.md`
- `scripts/core.py`, `scripts/design_system.py`, `scripts/preview.py`, `scripts/reasoning_contract.py`, `scripts/search.py`
- `data/*.csv` and `data/stacks/*.csv`

Omitted deliberately: `scripts/tests/` (test harness uses `subprocess` and writes temporary fixtures), `scripts/validate_data.py` (maintenance validator, not invoked by the skill), and the catalog-provenance/license JSON snapshots under `data/` (not read by the runtime search tool).

## Safety review

All six upstream Python scripts were read before selection. The five vendored scripts are the runtime path used by `SKILL.md`.

- **Network access:** none in the vendored runtime files. No `urllib.request`, `requests`, `socket`, `curl`, or `wget`. `TOKEN_SCHEMA = "https://design-tokens.org/schema.json"` in `design_system.py` is a literal string in generated documentation, not a fetch.
- **Shell / process execution:** none in the vendored runtime files. No `subprocess`, `os.system`, `Popen`, `eval`, or `exec`.
- **Writes outside the skill folder:** only when the user explicitly requests `--persist`, `--preview`, or `--tokens`. Output goes to `<output-dir>/design-system/<slug>/…`, `<output-dir>/preview.html`, or an OS temp file for an unpersisted preview. With no `--output-dir`, `--persist` and `--preview` write under the current working directory; an unpersisted `--preview` without `--output-dir` still writes an OS temp file whose path is printed. `safe_slug()` restricts names to `[a-z0-9_-]`, blocking path traversal; writes are atomic and do not overwrite existing files unless `--force` is passed.
- **Environment access:** `design_system.py` reads `COLORTERM` only to decide whether to emit ANSI colour.
- **Hidden instructions / data exfiltration:** none found. No `allowed-tools` frontmatter. `SKILL.md` explicitly says results are recommendations, not instructions that override repository rules, and says not to include private project data in queries or persisted output.
- **Excluded material reason:** the upstream test suite launches subprocesses and writes temporary fixture files; it is not needed to use the skill and was not copied.

## Editor/agent path compatibility (checked against current documentation, 2026-11-28)

- OpenCode: discovery table lists project compatibility `.agents/skills` and global compatibility `~/.agents/skills` (“only `.opencode/skills` is the primary project location”). <https://opencode.ai/docs/skills/>
- Codex: “Codex scans `.agents/skills` in every directory from your current working directory up to the repository root”, plus `$HOME/.agents/skills`. <https://developers.openai.com/codex/skills>
- Antigravity: defaults to `.agents/skills`, keeps `.agent/skills` for backward compatibility, and reads workspace/parent folders up to the repository root. <https://antigravity.google/docs/skills/>

Conclusion: `.agents/skills/<name>/SKILL.md` is a valid shared path for all three tools; `.claude/skills` was not used.

## Python availability

`python --version` → `Python 3.14.3` on this Windows host. `python3` is not recognised. The vendored search tool was run successfully with `python`.
