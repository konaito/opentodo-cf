# First-run setup

The first time an account with no tasks opens the app, a full-page setup covers it. Every way of leaving (skip, Escape, finishing) writes `user_prefs.first_run = "done"` and `welcome = "seen"` as ordinary ops, so it never returns on any device. Verification has to close it to reach the quick add, then put the account back.

## Sub-features

- `setup-shown` shows `[data-setup="welcome"]` on an account with `first_run != "done"` and no live task.
- `setup-skip` closes it with `[data-setup-skip]`.
- `setup-restore` writes `first_run` and `welcome` back through `POST /api/v1/sync` so it shows again.

## How to get to it (user POV)

- Sign in to an account that has never finished the setup and has no tasks. Choose `Skip setup` to close it.

## Driving it with verify.sh

Preconditions:

- Signed in (`B2` passed).

- **Read the prior state.** `scripts/js/prefs.js` pulls the op log with a throwaway read device and keeps the last `user_prefs` op for `first_run` and `welcome` in `prefs-before.json` (`null` when never written).
- **Skip.** When `[data-setup]` is present, the script clicks `[data-setup-skip]`. `B3` passes when `[data-setup]` is gone and the quick add is present. When the setup is absent, `B3` passes as "not shown" and nothing is restored later.
- **Restore.** In cleanup, after the test task is purged, `scripts/js/restore-prefs.js` pushes two ops (`first_run`, `welcome`, prior value or `""`) with device `verify-opentodo-cf-restore`. `C2` passes on status 200, `applied == 2`, `rejected == []`.
- **Proof.** `C3` reloads and waits for `[data-setup="welcome"]`; `05-after-restore.png` shows it.

## Gotchas

- The setup shows only while the account has no live task. A leftover `verify-opentodo-cf …` task from a crashed run hides it, so the run purges leftovers first.
- `POST /api/v1/sync` never returns ops written by the same `device`; read with a different device name than the one that wrote.
- The sync endpoint answers 200 even when it rejects ops; check `rejected`.
- If a run dies between the skip and the trap (power loss, `kill -9`), the account keeps `first_run = "done"`. Restore it with `restore-prefs.js` and `{"values":{"first_run":"","welcome":""}}` from a signed-in session, then purge any `verify-opentodo-cf ` task.
- Ops are last-writer-wins by timestamp: the restore op is newer than the skip, so it wins on every device.
