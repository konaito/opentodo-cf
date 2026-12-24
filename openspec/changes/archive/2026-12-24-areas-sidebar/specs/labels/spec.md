## MODIFIED Requirements

### Requirement: Label views and counts
The sidebar SHALL show a collapsible "Labels" group at the same level as Projects, inside the sidebar's single scroller, closed on a device that has not stored a state for it and hidden until the user has a label, listing non-deleted labels by position, each opening a view of that label's open tasks across all projects grouped by project. With the default sidebar counts preference a sidebar label row SHALL show no count; with every count on (`appearance-preferences` "Sidebar counts preference") it SHALL show its open-task count, as `app-shell` "Sidebar structure" describes. The label's open-task count SHALL always be in the row's accessible name ("errand, 3 open tasks"), on the labels overview, and in the label view's page header. `g l` and the group's "All" action SHALL open the labels overview. Views and the counts in accessible names and on the overview SHALL be computed from local data and update live, so they are correct offline and follow other devices after sync.

#### Scenario: Open a label view
- **WHEN** the user selects "errand" in the sidebar
- **THEN** a view lists every open task carrying "errand", grouped by project, with the page header's count matching the row's accessible name

#### Scenario: Count updates live
- **WHEN** a task carrying "errand" is completed on another device and this device syncs
- **THEN** the "errand" count in the labels overview and in the sidebar row's accessible name decreases without a reload, and the sidebar row still shows no number

#### Scenario: Reachable under a long tree
- **WHEN** the user has forty projects
- **THEN** scrolling the sidebar's middle part reaches the Labels group, which does not scroll on its own

#### Scenario: Closed by default, pinned label visible
- **WHEN** the user pinned "errand" in an earlier version and opens the app on a new device
- **THEN** "errand" is listed once, in the Labels group, and the group's header reads "Labels" with its item count and no rows until the user opens it

#### Scenario: Numbers on the overview
- **WHEN** the user opens the labels overview with "errand" (3 open tasks) and "home" (none)
- **THEN** "errand" shows 3 and "home" shows no number, as before this change

#### Scenario: Every count on
- **WHEN** every sidebar count is on and a task carrying "errand" (3 open tasks) is completed on another device, which syncs
- **THEN** the sidebar row reads "errand 2" without a reload

### Requirement: Drop a task on a label
A task dragged from a list or a board SHALL be droppable on a label in the sidebar (the Labels group). Dropping SHALL add that label to the task, keeping its other labels, and a toast SHALL name the label with Undo; a task that already has the label SHALL be left unchanged and the toast SHALL say so. When the dragged task is part of the bulk selection, every selected task SHALL get the label as one batch. The task's position, project and dates SHALL not change. The write SHALL apply locally at once, work offline through the outbox and converge like any label change (the whole array, last writer wins). `l` remains the keyboard way to add a label.

#### Scenario: Add a label by dropping
- **WHEN** the user drags "Call the plumber" onto the label "errand" in the sidebar
- **THEN** the task carries "errand" in addition to its labels, stays where it was in the list, and the toast reads "Added errand" with Undo

#### Scenario: Already labelled
- **WHEN** the task already has "errand" and is dropped on "errand"
- **THEN** nothing is written and the toast says the task already has that label

#### Scenario: Drop while offline
- **WHEN** the device is offline and the user drops two selected tasks on "waiting"
- **THEN** both show the label at once and the change reaches the other devices after the next sync

## REMOVED Requirements

### Requirement: Pin a label

**Reason**: The sidebar has no Favourites group (`app-shell` "Areas group"), so the item would do nothing a person can see.

**Migration**: The labels are in the Labels group and on the labels overview (`g l`). Stored pins are kept.
