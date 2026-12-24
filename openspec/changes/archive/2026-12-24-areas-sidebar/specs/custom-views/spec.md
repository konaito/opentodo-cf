## RENAMED Requirements

- FROM: `### Requirement: Pinned views in the sidebar`
- TO: `### Requirement: Saved views in the sidebar`

## MODIFIED Requirements

### Requirement: Saved views in the sidebar
Every saved view SHALL be listed in a "Views" group in the sidebar, in the sidebar's single scroller, ordered by position, and SHALL be reorderable from its menu. With the default sidebar counts preference a sidebar view row SHALL show no count; with every count on (`appearance-preferences` "Sidebar counts preference") a list view's row SHALL show its open-match count, as `app-shell` "Sidebar structure" describes, and a dashboard's row none. The open-task count, computed locally, SHALL always be in the row's accessible name ("Waiting, 2 open tasks"), on the Views overview opened with `g v` and the group's "All" action, and in the view's page header. A saved view whose query no longer parses SHALL keep an error mark on its row with the message in its accessible name, in place of any count. The Views group SHALL start closed on a device that has not stored a state for it, and SHALL be hidden until the user has a saved view. A view's pinned flag SHALL stay stored, synced and readable and writable through the API, and SHALL not change where the sidebar lists the view (`app-shell` "Areas group"). The sidebar SHALL reflect order and renames from other devices after sync, and counts SHALL update live from local data without a reload.

#### Scenario: Count and order
- **WHEN** the user has saved "Work tomorrow" (4 open matches) and "Waiting" (2) and moves "Waiting" first
- **THEN** the Views group shows "Waiting" above "Work tomorrow" with no visible numbers, their accessible names read "Waiting, 2 open tasks" and "Work tomorrow, 4 open tasks", the Views overview lists "Waiting 2" above "Work tomorrow 4", and the order is the same on other devices after sync

#### Scenario: Count in the header, not the row
- **WHEN** the user opens "Work tomorrow" from the sidebar
- **THEN** the page header's meta reads "4", the sidebar row stays without a number, and completing one match changes the header to "3" and the row's accessible name to "Work tomorrow, 3 open tasks" without a reload

#### Scenario: Pin to Favourites
- **WHEN** an older client or the API sets the pinned flag of "Waiting"
- **THEN** "Waiting" stays listed once, in the Views group in its place, its menu has no pin item, and the flag reads true through the API

#### Scenario: Unpin
- **WHEN** an older client or the API clears the flag
- **THEN** the sidebar does not change, and "Waiting" is still in the Views group and the Views overview

#### Scenario: Closed on a new device
- **WHEN** a user with three saved views signs in on a new device
- **THEN** the Views group header reads "Views 3" with no rows under it, opening it lists the three rows, and the choice is remembered on that device only

#### Scenario: Every count on
- **WHEN** every sidebar count is on and the user completes one of the 4 matches of "Work tomorrow"
- **THEN** its sidebar row changes from "4" to "3" without a reload, and the board "Week" in the same group shows no number

### Requirement: View menu actions
Every saved view SHALL have one action menu, the same in the sidebar, the views overview, the view header and on dashboards, in the order of every object menu (`action-menus`): Rename, Appearance… (its icon); Move up and Move down, each only where the view can go; a checkable "Start view on this device", and for a list view Display mode and "Make a routine"; then Delete view. Deleting SHALL require confirming a dialog stating that tasks are not affected. Order and rename are operations that work offline and converge; the start view stays a per-device preference. A row of the views overview SHALL show the view's mark, its name, its open count (or its error mark) and its menu button, and SHALL NOT show its query, its number of panels or a pin button.

#### Scenario: Same menu everywhere
- **WHEN** the user opens the menu of "Waiting" from the sidebar and then from the view header
- **THEN** both menus list the same items in the same order with the same checked start view

#### Scenario: Start view is checked
- **WHEN** "Waiting" is the start view on this device and the user opens its menu
- **THEN** "Start view on this device" is checked; activating another view's item moves the check there and is not synced to other devices

#### Scenario: Delete needs confirmation
- **WHEN** the user chooses "Delete view" on "Waiting"
- **THEN** a dialog names the view and says its tasks are not affected, and the view is deleted only after "Delete view" is pressed, offline included

#### Scenario: Move within Favourites
- **WHEN** "Waiting" was pinned, is second among the saved views, and the user chooses Move up from its menu
- **THEN** it moves up among the saved views, and the stored favourites are unchanged

#### Scenario: A quiet overview row
- **WHEN** the user opens the views overview with the view "Deep work" (query `@deep-work | p1`, 2 open tasks)
- **THEN** its row shows its mark, "Deep work", 2 and its menu button, with no query and no Pin or Unpin button

### Requirement: Built-in views
The Views page SHALL list, before the saved views, the built-in views Waiting, Someday and Assigned to me (the last only while the user is a member of a shared project), each opening its own list at `/waiting`, `/someday` or `/assigned` with the same tasks as before. Each row SHALL show its count and no menu, since it has nothing to change; the page header carries no count, since each section bar has its own. A built-in view's page SHALL be titled "Views › <name>" like a saved view's, with Views marked current in the sidebar. A `list:` entry in the user's synced favourites (`list:waiting`, `list:someday`, `list:assigned`), written before this version, SHALL be kept and shown nowhere. A built-in view SHALL not be renamed, edited or deleted.

#### Scenario: Pin Waiting
- **WHEN** the stored favourites hold `list:waiting` from an earlier version
- **THEN** Waiting is on the Views page and opens `/waiting` as before, it is in no sidebar group, and the entry is kept

#### Scenario: Pinned offline
- **WHEN** the device is offline and the user opens the Views page
- **THEN** the built-in views show with their counts, from local data

#### Scenario: Rows line up
- **WHEN** the user opens the Views page with one saved view and three Someday tasks
- **THEN** Someday's row shows 3, and neither row has a pin button

#### Scenario: Title of a built-in view
- **WHEN** the user opens Waiting from the Views page
- **THEN** its title reads "Views › Waiting", "Views" goes back to the Views page, and Views is current in the sidebar

#### Scenario: Assigned to me only when shared
- **WHEN** a user who shares no project opens the Views page
- **THEN** it lists Waiting and Someday, and no Assigned to me

### Requirement: View icon
A saved view SHALL have an optional icon from the app's icon catalogue, an additive field that is null by default. A view without an icon, or with a name this client does not know, SHALL show the default icon of its kind. "Icon…" in the view menu SHALL offer the same icon picker as projects, including "No icon". The icon SHALL be shown wherever the view is listed with an icon: the Views group, the Views overview, the command palette, and the view's page header once the view has an icon of its own (a header without one keeps today's look). The Start view choice is a plain list of names and shows none.

The icon is not content, so it is not encrypted. It is written offline through the outbox, converges by last-writer-wins on the field, and is included in the export. Sync SHALL accept any string, so a newer catalogue stays additive. The API SHALL accept `icon` on create and patch as null or a catalogue name, and reject anything else.

#### Scenario: Choose an icon
- **WHEN** the user opens the menu of "Waiting", chooses "Icon…" and picks "hourglass"
- **THEN** the hourglass replaces the default icon in the Views group and the Views overview and appears in the view's header on this device at once, and on the user's other devices after sync

#### Scenario: Offline
- **WHEN** the device is offline and the user sets an icon on a view
- **THEN** it shows at once, survives a reload, and reaches the other devices when the network returns

#### Scenario: Unknown icon from a newer client
- **WHEN** a device receives a view whose icon is a name its catalogue does not have
- **THEN** it shows the view's default icon and keeps the stored name unchanged

#### Scenario: Set through the API
- **WHEN** a script PATCHes `{"icon":"hourglass"}` on a view with a bearer token
- **THEN** the response is 200 with the view carrying the icon, and devices show it after their next sync

#### Scenario: Invalid icon
- **WHEN** a patch body sets `icon` to `"not-an-icon"` or to `42`
- **THEN** the response is 400 `invalid_input` naming `icon` and nothing is written

#### Scenario: Unauthenticated
- **WHEN** a request without credentials patches a view's icon
- **THEN** the response is 401 `unauthorized` and nothing is written

#### Scenario: In the export
- **WHEN** the user downloads the export
- **THEN** each view in `views` carries `icon`, null for views without one

### Requirement: Eisenhower matrix template
The Eisenhower matrix template SHALL create four unpinned saved filters over priority and date, each with its rule, and one pinned board of the four in matrix order: Urgent and important, Important, not urgent, Urgent, not important, Neither. Important SHALL mean priority 1 or 2 and urgent a due date or deadline by tomorrow; the two not-urgent quadrants SHALL leave out parked tasks. Each query SHALL parse under the published grammar on the client and the server.

#### Scenario: The four quadrants
- **WHEN** the template is created
- **THEN** the filters are **Urgent and important** `(p1 | p2) & (due <= tomorrow | deadline <= tomorrow)` with the rule priority 1, due today; **Important, not urgent** `(p1 | p2) & !(due <= tomorrow | deadline <= tomorrow) & !someday` with priority 2, due next week; **Urgent, not important** `!(p1 | p2) & (due <= tomorrow | deadline <= tomorrow)` with priority 3, due today; **Neither** `!(p1 | p2) & !(due <= tomorrow | deadline <= tomorrow) & !someday` with priority 4, due cleared

#### Scenario: Create the matrix
- **WHEN** the user chooses New board, then "Eisenhower matrix", keeps the name "Eisenhower" and confirms
- **THEN** the board opens with the four panels in matrix order, the four filters are unpinned, the board has its pinned flag set, and all five are listed under Views in the sidebar

#### Scenario: Quadrants are exclusive
- **WHEN** the user has an open priority-1 task due today, a priority-2 task with no date, a priority-4 task due yesterday and a parked priority-3 task
- **THEN** the first three tasks each appear in exactly one quadrant (Urgent and important, Important, not urgent, Urgent, not important) and the parked task appears in none

#### Scenario: Re-plan by dragging
- **WHEN** the user drags the priority-4 task from "Urgent, not important" onto "Urgent and important"
- **THEN** the task gets priority 1 and today's date, leaves the source quadrant and shows in the destination, and Undo returns it

#### Scenario: Template parses on the server
- **WHEN** the four template queries are sent to `/api/v1/views` as list views
- **THEN** every one is accepted with 201
