# urgent Specification

## Purpose
Defines Urgent: every open task of the highest priority in one list, its count in the sidebar, and how to reach it.

## Requirements

### Requirement: Urgent list
The app SHALL have a list, Urgent, at `/urgent`, that holds every open task with priority 1 in the current workspace: with or without a date, late, deferred, parked in Someday, blocked, a subtask, and assigned to anyone. Tasks in the Trash and tasks of archived projects SHALL be left out. It SHALL be grouped by project in the sidebar's order, tasks without a project first, dated tasks before undated ones in each group, and a subtask SHALL name its parent. Selection, keyboard, row menu and task panel SHALL work as in the other built-in lists. A task SHALL leave the list only when it is completed, loses priority 1, is deleted, or its project is archived. No op field SHALL be added: the list reads the `priority` of the local tasks, so it works offline and follows other devices after sync.

#### Scenario: Dates do not matter
- **WHEN** one open P1 task has no date, one was due last week and one is parked in Someday
- **THEN** Urgent lists all three, and the late one that is due today or earlier is in Today too

#### Scenario: Leaving the list
- **WHEN** a P1 task is completed on another device and a second one is set to P2 here
- **THEN** both leave Urgent, the first after sync and the second at once

#### Scenario: Assigned to someone else
- **WHEN** a P1 task of a shared project is assigned to another member
- **THEN** it stays in Urgent and in its count, though Today leaves it out

#### Scenario: Nothing urgent
- **WHEN** there is no open P1 task
- **THEN** Urgent shows its empty state under the quick add

### Requirement: Adding in Urgent
A task added from Urgent, by its quick add, the phone's add sheet or the command bar, SHALL get priority 1 unless the line names another priority. It SHALL be written as any new task is, offline through the outbox.

#### Scenario: Quick add
- **WHEN** the user types "Call the bank" in Urgent offline and presses Enter
- **THEN** the task has priority 1 and is listed there at once

### Requirement: Urgent count
The sidebar's Urgent destination SHALL show the number of tasks the list holds in a red pill, also in its accessible name, and nothing at zero. The number SHALL be counted on the device and follow every sync. As a phone tab it SHALL show a red dot instead.

#### Scenario: The count follows the list
- **WHEN** the list holds three tasks and one is completed
- **THEN** the pill reads 2, and it is gone when the last one is completed

### Requirement: Reaching Urgent
Urgent SHALL be a primary destination between Upcoming and Anytime, and SHALL open with `g Shift+U`, from the command palette and by its address. It SHALL be offered as a start view, and a "Last used" start SHALL reopen it. On a phone it SHALL be in the drawer, and a tab once the user's stored destination order puts it among the first three.

#### Scenario: From the keyboard
- **WHEN** the user presses `g` then `Shift+U`
- **THEN** Urgent opens and its row in the sidebar is current
