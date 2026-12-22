# My turn

The first screen of the app lists what needs a person: labelled tasks, and what waits in observation. An item of observation opens in the side panel and is answered in observation.

## Sub-features

- `my-turn-first` opens the app at `/my-turn` when the device never chose a start view.
- `my-turn-off` shows tasks only when `OBSERVATION_URL` is unset.
- `my-turn-items` lists observation's items in `[data-lane=decide]` and `[data-lane=running]`.
- `my-turn-answer` links an open item to its page in observation.
- `my-turn-work` makes one row of the runs of one hook for one resource, and puts a failure with a later `retryAt` in `[data-lane=running]`.
- `my-turn-clear` clears a failure with `[data-work-clear]`, on every device, until the work fails again.
- `my-turn-repos` links a repository to a project with `[data-work-project]` in the panel (checked by `web/src/app/my-turn/myTurn.test.tsx`, not in the browser).
- `my-turn-failure` names why observation can't be read, in `[data-my-turn-failure]`.

## How to get to it (user POV)

- Open the app, or press the first item of the sidebar (`[data-destination=my-turn]`). Choose an item, then the button at the bottom of the panel.

## Driving it with verify.sh

- **Unconnected.** `verify.sh local browser` checks it as `M1`.
- **Connected.** `verify.sh local my-turn` starts the fake observation and runs `M2` to `M10`. `scripts/js/my-turn.js` reads the page and the API answer together.
- **Proof.** `m*.png`, `M*.json`, and the requests in `checks.jsonl`.

## Gotchas

- `timeout` takes 8 seconds: the Worker's own limit.
- The page keeps the last items in memory, so each scenario is a fresh load.
- The fake never stands in for the real observation: field names and Cloudflare Access are checked only against what `test/fixtures/fake-observation.mjs` was written from.
