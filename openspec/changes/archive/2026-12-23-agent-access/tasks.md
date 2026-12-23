## 1. Server

- [x] 1.1 Keys, sign-in, the routes, limits and repeated requests. Verify with `bunx vitest run -c vitest.config.ts` in `worker/`.
- [x] 1.2 `agent_name` in the op schema. Verify with `go test ./internal/sync`.

## 2. App

- [x] 2.1 The settings page of the Workers edition and the name on rows, details, comments, activity and history. Verify with `npx vitest run src/app/agentAccess.test.tsx src/app/AgentAccountsSection.test.tsx` in `web/`.

## 3. Docs and checks

- [x] 3.1 The setup guide in English and Japanese. Verify with `make docs-check`.
- [x] 3.2 The whole path with curl and a browser at 1280 and 390 px. Verify with `verify.sh local agents`.
