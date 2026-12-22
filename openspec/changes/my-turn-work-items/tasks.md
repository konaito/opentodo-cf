## 1. Reading observation

- [ ] 1.1 Title, repository, one item per work, `retryAt`, failure time. Verify with `npx vitest run test/observation.test.ts` in `worker/`.

## 2. Synced fields

- [ ] 2.1 `user_prefs.my_turn_cleared` and `project_prefs.repos`, generated files. Verify with `go test ./internal/sync ./internal/httpapi` and `bun run test` in `worker/`.

## 3. The list

- [ ] 3.1 Placement by `retryAt`, clearing with Undo, the repository's project, narrowing. Verify with `npx vitest run src/app/my-turn src/lib/myTurn` in `web/`.

## 4. Docs and checks

- [ ] 4.1 `docs/my-turn.md`, `docs/sync.md`, the changelog fragment, 14 languages. Verify with `make docs-check` and `node scripts/i18n-check.mjs`.
- [ ] 4.2 Browser run against the fake observation at 1280 and 390 px. Verify with `verify.sh local my-turn`.
