# Quick add a task

A person types a title into the quick add at the top of the Inbox and presses Enter; the task appears in the list at once, is pushed to the server through the op log, and is still there after a reload.

## Sub-features

- `quick-add-create` adds a row `li[data-task-id]` with the typed title.
- `quick-add-server` makes `GET /api/v1/tasks` return the same id.
- `quick-add-reload` keeps the row and the API entry after a reload.

## How to get to it (user POV)

- Open the Inbox, click the field `Add a task` (`[data-quick-add-row] [role=combobox]`), type a title, press Enter.

## Driving it with verify.sh

Preconditions:

- Signed in and the setup closed (`B3` passed). The app opens on My turn, which has no quick add, so the script opens the Inbox from the sidebar first.

- **Create.** The script fills `[data-quick-add-row] [role=combobox]` with `verify-opentodo-cf <run>` and presses Enter. `scripts/js/find-task.js` polls for up to 20 s until a `li[data-task-id]` whose `[data-row-title]` equals the title exists and `GET /api/v1/tasks` returns that id with `deleted_at == null`. `B4` passes on both.
- **Reload.** `agent-browser reload`, wait for the app shell, then the same check. `B5` passes on both.
- **Proof.** `03-task-created.png`, `03-task-created.aria.txt`, `04-after-reload.png`, and the ids in `checks.jsonl`.

## Gotchas

- The row shows before the op is pushed; the first `GET /api/v1/tasks` can miss it. Poll, do not sleep.
- The quick add parses dates and priorities from the title. Keep test titles free of words like `tomorrow` or `p1`; `verify-opentodo-cf <YYYYMMDD-HHMMSS>-<target>` stays a plain title.
- Cleanup deletes and then purges every task whose title starts with `verify-opentodo-cf `, so the Trash keeps nothing either.
