# Source and safety record — web-design-guidelines

## Provenance

- Upstream: <https://github.com/vercel-labs/agent-skills>
- Pinned commit: `5a37a6329fbad3666c3207392a6a7c0110e92efb`
- Upstream skill path: `skills/web-design-guidelines/`
- Installed path: `.agents/skills/web-design-guidelines/`
- Version: `1.1.0` from the `SKILL.md` frontmatter.
- Guidelines snapshot source: <https://github.com/vercel-labs/web-interface-guidelines/blob/434b7f91364665f2f733b310ec54809bf8f37937/command.md>
- Guidelines SHA-256: `d246b026f4f29b5823a9cc857f9edf3d2507002e055e32040cadeaf3b38e0234`. Verified locally after normalising the checked-out file to LF; the vendored `references/command.md` now hashes to exactly that value. The raw Windows checkout used CRLF and therefore hashed to `d9d63639…` before normalisation.

## Files vendored

- `SKILL.md`, `SOURCE.md`
- `references/command.md`

No scripts, assets, or other skills from `agent-skills` were copied.

## Runtime fetch question

The public skills listing at <https://skills.sh/vercel-labs/agent-skills/web-design-guidelines> summarises the skill as “Fetches the latest guidelines from a remote source before each review”. The vendored `SKILL.md` says the opposite: rules are bundled in `references/command.md`, “Read that file before each review. Do not fetch rules from the network.” The “Updating the Guidelines” section does contain manual `gh api` and `curl` commands, but those are for a human updating the snapshot, not for the review workflow.

Resolution for this PR: treat the bundled snapshot as authoritative. The audit used only `references/command.md`; no network fetch was performed. Exception documented rather than silently relying on a runtime download.

## License status

The upstream repository has no `LICENSE` or `COPYING` file, the GitHub license endpoint returns 404, and `package.json` has no `license` field. Nothing forbids copying, but the terms are unclear. No licence text was invented. Owner should confirm redistribution terms before publishing this skill outside the repository; this is flagged in the PR description.

## Safety review

- **Files/scripts:** only two Markdown files. No scripts, binaries, or data loaders.
- **Network access:** none in the review path. The only URLs are provenance/update references in `SKILL.md`.
- **Shell commands:** none executed by the skill. The manual `gh`/`curl` update commands were not run.
- **Writes outside the skill folder:** none. The update procedure would write `references/command.md`, but it is not part of review execution.
- **Instructions to ignore rules / exfiltrate / run hidden commands:** none found. The bundled `command.md` only defines audit output format and review criteria.
- **`allowed-tools`:** none in frontmatter.

## Editor/agent path compatibility

Same shared path finding as the other skill: OpenCode, Codex, and Antigravity all read project skills from `.agents/skills/<skill-name>/SKILL.md` (see `.agents/skills/ui-ux-pro-max/SOURCE.md` for cited documentation).
