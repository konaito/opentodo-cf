## D1. A built-in list, not a saved view

`urgent` is one more scope of the task list, next to Anytime and Assigned to me, so rows, selection, keyboard, the panel and the empty state are the existing ones. One test, `isUrgent`, decides the list, its incremental patch and the count, so they cannot differ. Deferred, parked and blocked tasks and those assigned to others are included: only completing a task or changing its priority takes it off. Rejected: a saved view with the query `p1`, pinned for everyone. It has no fixed place, no red count and no default priority for what is added, and it would write a row to each account.

## D2. The count is a red pill

`SidebarItem` gets `countTone="danger"`, which draws its count in `canvas` on `danger`. The softer `danger-soft` was tried first: on the sidebar it was too close to the background to look like a badge. Its accessible name, the icon rail and the native sidebar use the same count as Inbox and Today. The sidebar counts preference does not change it.

## D3. The eighth destination

`MAX_PRIMARY_DESTINATIONS` rises from seven to eight; the issue asks for the place. An order stored before this change lists Urgent after Upcoming, not last, and keeps the order of the others and its phone tabs: Urgent becomes a tab only when the stored order names it. Moving any destination stores the whole order, so from then on Urgent counts for the tabs. The default tabs stay My turn, Today and Upcoming.

## Impact

- Data: none. No op field, no migration, no server change.
- Interface budget: primary destinations 7 to 8, one shortcut (`g Shift+U`), no new chrome. No proposal stories: the list is the existing layout.
- No dependency, no outbound request.
