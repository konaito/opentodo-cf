## 1. Reading observation

- [x] 1.1 `worker/src/routes/observation.ts` and `worker/test/observation.test.ts`: signed-in only, off, empty, many, timeout, down, 401, 403, login redirect, HTML answer, hostile text, no token in a response or a log. Verify with `npx vitest run test/observation.test.ts` in `worker/`.

## 2. The list

- [x] 2.1 Route, sidebar destination, start view, palette, project filter. Verify with the sidebar, start view and features tests.
- [x] 2.2 `MyTurnView` and `WorkItemPanel`, with tests for lanes, failure, hostile text, filter and the empty page.

- [x] 2.3 Phone tab bar and drawer, and a reload of the Inbox. Verify with the tab bar, phone drawer, tablet shell and shell tests.

## 3. Docs and checks

- [x] 3.1 `docs/my-turn.md`, the changelog fragment, 14 languages, design decision. Verify with `make docs-check` and `node scripts/i18n-check.mjs`.
- [x] 3.2 Browser run against the fake observation at 1280 and 390 px. Verify with `verify.sh local my-turn`.
