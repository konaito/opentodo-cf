# Urgent

Every open task with priority 1 in one list, with its number in red in the sidebar.

## Sub-features

- `urgent-list` lists open priority 1 tasks with or without a date, and subtasks.
- `urgent-count` shows their number in `[data-destination=urgent] [data-count-tone=danger]`, and nothing at zero.
- `urgent-add` gives priority 1 to what is added there.
- `urgent-leave` takes a task off when it is completed or loses priority 1, on every device.
- `urgent-offline` opens and changes offline.

## How to get to it (user POV)

- Press Urgent in the sidebar, or `g` then `Shift+U`. On a phone, open the menu first.

## Driving it with verify.sh

- `verify.sh local urgent` runs `U1` to `U8`. `scripts/js/urgent.js` writes over the API as the signed-in person and reads the page.
- Archived projects, the Trash, tasks assigned to others and the phone tab are checked by `web/src/app/urgentView.test.tsx` and `web/src/lib/listGroups.test.ts`, not in the browser.

## Gotchas

- An idle page polls the server every 30 s, so a change from another device can take that long. `expect_urgent` waits up to 60 s.
- Restoring `first_run` shows the setup again only from the app's start address, so the journey ends there.
