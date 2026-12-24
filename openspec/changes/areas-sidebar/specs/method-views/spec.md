## MODIFIED Requirements

### Requirement: Waiting view
The app SHALL offer a Waiting view at `/waiting`, a built-in view on the Views page (`custom-views` "Built-in views"), reachable from the command palette and `g` then `Shift+W`, and choosable as a start view. It SHALL NOT be a sidebar or More destination of its own. It SHALL list every live open task that the user can see and that is blocked by an open task or assigned to someone other than the user. Tasks SHALL be grouped by assignee name, then "Blocked by another task". Each row SHALL show its project and, for blocked tasks, the first open blocker. The view SHALL work offline and reflect remote changes live.

#### Scenario: Delegated in triage
- **WHEN** the user delegates "Fix the tap" to Ana from inbox triage
- **THEN** "Fix the tap" is listed in Waiting under Ana

#### Scenario: Blocker done
- **WHEN** a task's only blocker is completed on another device and the change syncs
- **THEN** the task leaves Waiting and becomes actionable

#### Scenario: Nothing waiting
- **WHEN** nothing is delegated or blocked
- **THEN** Waiting says "Nothing is waiting on anyone." with "Open Anytime"
