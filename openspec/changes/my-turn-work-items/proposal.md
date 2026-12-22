## Why

With real failures in it, My turn showed five rows with the same title, three of them about the same issue and four of them waiting for a usage limit to reset. The title was the hook's, not the work's, nothing could be cleared, and choosing a project hid everything from observation. See [konaito/opentodo-cf#10](https://github.com/konaito/opentodo-cf/issues/10).

## What changes

- A run is titled by the issue or message that started it, with its repository, when observation says so. Without that, the hook's name stays the title.
- Runs of the same hook for the same resource become one item, the newest. An older failure is gone once a newer run is going or succeeded.
- A failure that can be retried later waits under In the background with that time, and returns to Decide when the time has passed.
- A failure can be cleared in one press, with Undo. It stays cleared on the person's other devices and returns when the same work fails again.
- A repository can be linked to a project from an item, in one choice. Narrowing to the project then shows the items of its repositories.

## Scope

- In: the route and the list of the Workers edition, one additive field on `user_prefs` and one on `project_prefs`, the docs.
- Out: changing anything in observation, clearing approvals, results and questions (they stay until answered in observation), linking a repository that has no item. No ROADMAP item. No new environment variable and no breaking change to the op log.
