## 1. Server

- [x] 1.1 The list, `auth/status`, the script and its table. Verify with `bun run endpoints && bunx vitest run -c vitest.config.ts` in `worker/`.

## 2. App

- [x] 2.1 Leave out what is missing, and open a page that is there for its address. Verify with `npx vitest run src/app/unavailableParts.test.tsx` in `web/`.
- [x] 2.2 Request the manifest with credentials. Verify with `verify.sh local screens` (S1 to S3).

## 3. Docs and checks

- [x] 3.1 The list of what is left out in English and Japanese, and the step for merging upstream.
- [x] 3.2 Every screen at 1280 and 390 px without a 404 or 302. Verify with `verify.sh local screens`.
