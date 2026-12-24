## 1. The two sides

- [x] 1.1 Which projects are areas, moves and sorting on one side, making one. Verify with `npx vitest run src/lib/areas.test.ts` in `web/`.
- [x] 1.2 The sidebar's two groups, find, folds, palette. Verify with `npx vitest run src/app/sidebarAreas.test.tsx src/app/sidebar.test.tsx src/app/palette/registry.test.tsx`.
- [x] 1.3 The phone's Projects tab. Verify with `npx vitest run src/phone/phoneAreas.test.tsx src/phone/phoneProjects.test.tsx`.

## 2. Favourites

- [x] 2.1 No group and no pin item, pins still stored. Verify with `npx vitest run src/app/favouritesMenus.test.tsx`.

## 3. Settings

- [x] 3.1 Sign out where it ends every device, and the badge notice. Verify with `npx vitest run src/app/unavailableParts.test.tsx src/app/appBadge.test.tsx`.

## 4. Docs and checks

- [x] 4.1 The guide, 14 languages, design decision, changelog. Verify with `make docs-check` and `node scripts/i18n-check.mjs`.
- [x] 4.2 Browser run at 1280 and 390 px. Verify with `verify.sh local areas`.
