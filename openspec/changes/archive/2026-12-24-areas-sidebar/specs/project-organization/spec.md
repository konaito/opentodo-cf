## MODIFIED Requirements

### Requirement: All projects page
The app SHALL offer an All projects page at `/projects`; below 768 px its active projects are the Projects tab's cards instead (phone-ui "The Projects tab as cards"), with From a template and Archived projects in its menu, and the rest of this requirement applies from 768 px and to the archived projects, reachable with `g Shift+P`, from the palette and from an "All" action on the Projects header, using the page template: Active and Archived tabs with their counts while a project is archived (without one, the active list alone), a find field that narrows the tree keeping ancestors, New project and From a template as actions (below 768 px New project as the bar's one add and From a template in the page's menu), and the projects as a table. The table SHALL keep the project tree (sub-projects indented under their parent, fold and unfold, Collapse all and Expand all in the page menu) and SHALL show for each project its name with icon and colour, its health (statistics "Project health") with its detail, its progress as a ring and a percentage, its open task count, its next due date in the danger colour when it is before today, the members of a shared project as avatars (up to three, then "+n"), when it last changed, and its menu; a click anywhere on a row SHALL open the project. A row's figures SHALL follow the sidebar's rule: a folded row includes its live, unarchived sub-projects, an expanded row only its own tasks. A note under the table SHALL say that health is worked out on the device. Every column but People SHALL sort by its header among siblings, so the tree stays a tree: the first activation in the column's natural direction (health from the most urgent, last change from the newest, the others ascending), the second reversed, the third back to the user's own order, with missing values last in both directions and the sorted column marked for assistive technology; the sort lasts while the page is open. The rows SHALL be reachable by keyboard: Up and Down (and `j`, `k`), Home and End move between rows, Left folds a row or moves to its parent, Right unfolds it, Enter opens the project, and Down from the find field enters the table. The table SHALL drop columns from its end as it narrows (Updated under 68 rem, People under 60 rem, Progress under 52 rem, Next due under 44 rem, Open, Health and the health detail under 36 rem), so a phone shows the name without scrolling sideways; under 36 rem the health word SHALL move under the project name, the Health column and the visible header row SHALL be hidden, so the name keeps the row's width. Where the health detail is dropped, the health word SHALL still say why: it SHALL show the detail in a tooltip on hover and keyboard focus and in place under the word on a tap, without opening the project, and assistive technology SHALL read the detail at every width. The page SHALL render from local data, work offline, and update live after sync.

#### Scenario: Find a project
- **WHEN** the user presses `g Shift+P` and types "des"
- **THEN** the page shows "Work › Hiring › Designer" and "Website launch › Design" with their ancestors and no other project, and Enter on the first opens it

#### Scenario: Every project is one click away
- **WHEN** the user's sidebar shows collapsed Projects and Areas groups
- **THEN** the "All" action on the Projects header opens the page listing all thirty projects

#### Scenario: Offline
- **WHEN** the device is offline
- **THEN** the page lists the projects with their health, progress, counts and dates, the archived projects, and the find field works

#### Scenario: A table that says where to look
- **WHEN** "Home renovation" has a task due two days ago, "Personal admin" has an open task "passport" whose deadline passed, "Reading" has had no change for nine days, and "Work" has one task completed and one open due next week
- **THEN** the table reads "Overdue · 1 late" for Home renovation with its next due date in the danger colour, "Late · passport" for Personal admin, "Quiet · 9 days" for Reading, and "On track" with "50%" for Work

#### Scenario: Sort by health
- **WHEN** the user activates the Health header, then again, then a third time
- **THEN** the projects are ordered from Late to On track with projects that have nothing open last, then reversed with those projects still last, then back in the user's own order, and sub-projects stay under their parent each time

#### Scenario: Keyboard through the table
- **WHEN** focus is on "Home", which has the sub-project "Garden", and the user presses `j`, Left, Left, Right and Enter
- **THEN** focus moves to Garden, back to Home, Home folds and hides Garden, unfolds again, and Home opens

#### Scenario: Folded row sums its sub-projects
- **WHEN** "Home" has 2 open tasks and "Garden" under it has 3, one of them due yesterday
- **THEN** expanded, Home reads 2 open and On track and Garden reads 3 and Overdue; folded, Home reads 5 and Overdue

#### Scenario: Phone width
- **WHEN** the page is opened at 360 px wide
- **THEN** each row shows the project's name across the row with its health word under it, no header row and no tabs while nothing is archived, and the page does not scroll sideways

#### Scenario: Why on a phone
- **WHEN** the page is opened at 360 px wide and the user taps "Overdue" on Home renovation's row
- **THEN** "1 late" shows under the word, the project does not open, and a second tap hides it again

#### Scenario: Why with a mouse
- **WHEN** the table is narrower than 36 rem and the user hovers or focuses "Late" on Personal admin's row
- **THEN** a tooltip reads "passport"

#### Scenario: Read aloud
- **WHEN** a screen reader reads Reading's row at any width
- **THEN** it reads "Quiet" followed by "9 days"

#### Scenario: Large text on a phone
- **WHEN** the page is opened at 360 px wide with the browser's text size at 20 px
- **THEN** each row shows the project's full width name with its health word on the line under it, and there is no Health column

#### Scenario: Cards on a phone
- **WHEN** the person opens `/projects` on a 390 px phone
- **THEN** the projects show as cards, not as a table, and the page's menu offers From a template and Archived projects

#### Scenario: Projects, then areas
- **WHEN** the user opens All projects without sorting, with two projects and one area made between them
- **THEN** the table lists both projects, then the area, and Move up on the area offers no place among the projects

### Requirement: Drop a task on a project
A task dragged from a list or a board SHALL be droppable on a project row in the sidebar (in Projects or Areas) and on the Inbox entry. While the pointer is over a target the target SHALL show the drop ring and the list SHALL not show a drop line. Dropping on a project SHALL move the task to that project exactly as the Move action does, with its sub-tasks, through the operation log, and a toast SHALL name the project with Undo. Dropping on the Inbox SHALL move the task to the Inbox as "Move to the Inbox" defines. When the dragged task is part of the bulk selection, every selected task SHALL move as one batch. Dropping on the project the task is already in, on a project the user may not add tasks to, or pressing Escape SHALL change nothing. The move SHALL apply locally at once, work offline through the outbox and converge per field like any move; on touch the drag starts after the same long press as reordering. `m` remains the keyboard way to move.

#### Scenario: Drop on a project
- **WHEN** the user drags "Buy paint" from the Inbox and releases it over "Home renovation" in the sidebar
- **THEN** the task leaves the Inbox and is in "Home renovation", and the toast reads "Moved to Home renovation" with Undo

#### Scenario: Drop a dated task on the Inbox
- **WHEN** a task without a project is due today and the user drags it from Today onto the Inbox in the sidebar
- **THEN** its do-on date is cleared, it leaves Today and is listed in the Inbox, and the toast reads "Moved to Inbox" with Undo

#### Scenario: Several selected tasks
- **WHEN** three tasks are selected and the user drags one of them onto "Work"
- **THEN** all three move to "Work" and one Undo moves all three back

#### Scenario: Viewer of a shared project
- **WHEN** the user drags a task over a project where they are a viewer
- **THEN** the project shows no drop ring and releasing there changes nothing

#### Scenario: Offline move converges
- **WHEN** the phone is offline, the user drops a task on "Work", and the laptop renames the same task meanwhile
- **THEN** after both sync every device shows the renamed task in "Work"

### Requirement: The sidebar's project menu
A project's menu in the sidebar, in Projects and in Areas, SHALL be the project header's menu: the same items for the person's role, with the same handlers, confirmations and dialogs, led by the header's Share button as Share project (Members for a role that only sees the members), which opens the same Share dialog, and with Move up and Move down for the row, where the person may reorder it and the row can go, in their place in the order of every object menu (`action-menus`), after Appearance…. The menu of an area SHALL name its delete Delete area. A right-click on a sidebar row that has a menu SHALL open that menu and suppress the browser's own, except in a text field (the inline rename) and over selected text; a right-click raised by touch SHALL be suppressed and left to the touch hold. Archiving or deleting a project from the sidebar SHALL go to the Inbox only when that project's page is open, and leave any other page as it is. The All projects page keeps its own row menu.

#### Scenario: The whole menu from the sidebar
- **WHEN** the owner right-clicks the second of three projects in the sidebar
- **THEN** its menu opens with Share project, then Rename and Appearance…, Move up and Move down, and the header's other items (Move to, Duplicate, Save as template, Fields, Activity, History, Routines, Display mode, Archive, Delete last), and the browser's menu does not appear

#### Scenario: The same role rules
- **WHEN** an editor of a shared project opens its sidebar menu
- **THEN** it offers what the header offers an editor, without Rename, Appearance…, Archive or Delete

#### Scenario: Share from the sidebar
- **WHEN** the owner chooses Share project in a sidebar project's menu
- **THEN** the project's Share dialog opens, as from the header's Share button, and a viewer of a shared project finds Members there instead

#### Scenario: Archive from another page
- **WHEN** the person is in Today and archives a project from its sidebar menu
- **THEN** the project is archived after the confirmation and Today stays on screen

#### Scenario: Rename keeps the field's menu
- **WHEN** the person right-clicks inside the inline rename field of a sidebar project
- **THEN** no app menu opens and the field's own menu appears

## REMOVED Requirements

### Requirement: Pin a project

**Reason**: The sidebar has no Favourites group (`app-shell` "Areas group"), so the item would do nothing a person can see.

**Migration**: Every project is in Projects or Areas and on the All projects page. Stored pins are kept.
