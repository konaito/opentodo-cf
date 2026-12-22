## 1. The list

- [x] 1.1 The scope, its patch and the count. Verify with `npx vitest run src/lib/listGroups.test.ts src/lib/incrementalEquivalence.test.ts src/lib/sidebarCounts.test.ts` in `web/`.
- [x] 1.2 Destination, stored order, phone tab, route, shortcut, palette, start view, quick add. Verify with `npx vitest run src/app/urgentView.test.tsx src/app/sidebar.test.tsx src/lib/appearance.test.ts`.

## 2. Docs and checks

- [x] 2.1 The guide, 14 languages, design decision, changelog fragment. Verify with `make docs-check` and `node scripts/i18n-check.mjs`.
- [x] 2.2 `priority` over the API of the Workers edition. Verify with `npx vitest run test/api.test.ts` in `worker/`.
- [x] 2.3 Browser run at 1280 and 390 px. Verify with `verify.sh local urgent`.
