## 1. The field and its rules

- [x] 1.1 `task.area_id` in the op schema and the generated files. Verify with `go test ./internal/sync`.
- [x] 1.2 Reading and writing the pair. Verify with `npx vitest run src/lib/taskArea.test.ts` in `web/`.

## 2. The web app

- [x] 2.1 The Area row in a task's details. Verify with `npx vitest run src/app/task-detail/taskArea.test.tsx`.
- [x] 2.2 The lists of an area and of a project. Verify with `npx vitest run src/app/areaList.test.tsx`.
- [x] 2.3 The counts. Verify with `npx vitest run src/lib/taskAreaCounts.test.ts`.
- [x] 2.4 Copies, moves, subtasks and repeating tasks. Verify with `npx vitest run src/lib/taskAreaWrites.test.ts` and `go test ./internal/sync`.
- [x] 2.5 The question before a flow change. Verify with `npx vitest run src/app/menus/flowAreaQuestion.test.tsx`.
- [x] 2.6 Deleting and restoring. Verify with `npx vitest run src/lib/taskAreaWrites.test.ts`.

## 3. Sync, docs and checks

- [x] 3.1 An older Worker holds the field. Verify with `bun run test test/heldArea.test.ts` in `worker/`.
- [ ] 3.2 The guide, 14 languages, changelog. Verify with `make docs-check` and `make i18n-check`.
- [ ] 3.3 Browser run at 1280 and 390 px. Verify with `verify.sh local areas`.
