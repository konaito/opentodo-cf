## Why

My turn said "Retry from 5:43" and "2 to retry later" about failures that nothing retries. It read as if they would run again by themselves. Once the time had passed, the row looked like any other failure. See [konaito/opentodo-cf#13](https://github.com/konaito/opentodo-cf/issues/13).

## What changes

- The row, the panel and the group's header say from when a failure can be retried, in every language.
- After that time, the row and the panel say that it can be retried now.

## Scope

- In: three messages of My turn, the docs.
- Out: retrying anything, how items are grouped or ordered. No ROADMAP item, no new environment variable, no change to the op log.
