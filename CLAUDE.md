@AGENTS.md

OpenSpec workflow for Claude Code: `/opsx:propose "<idea>"` plans a change, `/opsx:apply` implements it, `/opsx:archive` merges its specs into `openspec/specs/`. Project constraints for artifacts live in `openspec/config.yaml`.

UI work: the `ui` skill (`.claude/skills/ui`) and the `ui-reviewer` agent.

Workers edition (this fork, `worker/`): before a pull request, run the `cloudflare-do-safety` skill and put the result in the "cloudflare-do-safety" section of the pull request. This repository does not deploy; see `CLOUDFLARE.md`. Never put a real deployment's values in tracked files (`worker/test/private-values.test.ts`).
