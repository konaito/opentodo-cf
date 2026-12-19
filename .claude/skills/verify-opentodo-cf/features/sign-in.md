# Sign in

A person signs in with Cloudflare Access's one-time PIN: they enter their email, receive a six-digit code by mail, enter it, and land in OpenTodo as that email. The Worker creates the user and a default workspace on the first request.

## Sub-features

- `signin-request` asks Access for a code for `OTCF_EMAIL`.
- `signin-code` reads the code from Gmail and submits it.
- `signin-landing` returns to https://todo.konaito.com with `/api/v1/me` answering that email.
- `signin-d1` provisions exactly one `users` row for the email.

## How to get to it (user POV)

- Open https://todo.konaito.com, type the email in `Email`, choose `Send login code`, then type the code from the mail and choose `Verify`.

## Driving it with verify.sh

Preconditions:

- `verify.sh prod doctor` prints `PASS D0` (gog can read `OTCF_EMAIL`).

- **Request.** `verify.sh prod browser` opens `/`, expects the origin `https://fybejp.cloudflareaccess.com`, screenshots `01-access-login.png`, fills `input[type=email]` and clicks `button[type=submit]`. The page then has `#code`.
- **Code.** `scripts/otp.sh <since>` polls Gmail for the subject `Cloudflare Access login code for todo.konaito.com` received at or after the request and prints the code. The script sets `#code` through `eval --stdin` and clicks `[data-testid=verify-otp-code-button]`. `B1` passes when the browser is back on `https://todo.konaito.com`.
- **Landing.** `B2` passes when `GET /api/v1/me` from the page is 200 with `user.email == $OTCF_EMAIL`; `state-after-login.json` keeps the answer.
- **D1.** `B6` runs `cf d1 query 22ecd809-b1f9-4aad-a970-352b8f060eb1 --sql "SELECT COUNT(*) AS users, SUM(email = '$OTCF_EMAIL') AS ceo FROM users"` and passes on `ceo == 1`. `users` (all accounts) is recorded, not judged.

## Gotchas

- A new code request invalidates the previous one. Two prod runs at once would read each other's codes; `verify.sh prod` refuses to start while `artifacts/verify/.prod.lock` is held by a live run.
- The code mail's plain body has the code alone on a line; the Gmail snippet has `Your login code: NNNNNN`. `otp.sh` reads the snippet first. The mail also carries a one-click callback URL with `nonce`, `code` and `secret`: never print the body.
- `local` has no Access login: dev.mjs signs an Access JWT for `DEV_ACCESS_EMAIL` on every request, so `B1` and `B6` do not run there.
- The Access session lives only in the run's browser session and is not saved; each prod run signs in again and sends one mail.
