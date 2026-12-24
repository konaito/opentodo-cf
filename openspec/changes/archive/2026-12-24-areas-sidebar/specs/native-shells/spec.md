## MODIFIED Requirements

### Requirement: Sidebar view over the bridge
Over bridge version 2 the web app SHALL provide a `sidebar` view that lists what the web sidebar lists at the same moment, except that it still has the favourites as a group and the areas among the projects (`app-shell` "Areas group" is not drawn natively yet): the primary destinations in the person's order with their counts (also in words, for a screen reader), the favourites, the projects with their folders, colours and progress, the labels and the filters, which entry is selected, and each group's fold. A fold made through the `task` intent's `fold` action SHALL be stored where the web sidebar stores it. The view's menu SHALL open the web pages where projects and labels are made and arranged, and Settings. For an end-to-end encrypted account that is locked, the view SHALL carry the destinations and their counts only. The view reads local data only, so it works offline and follows every change that sync brings in.

#### Scenario: Same content
- **WHEN** an account has two favourites, a folder of three projects and four labels, and the `sidebar` view is computed while the web sidebar shows
- **THEN** both list the same places, projects, labels and views with the same counts, colours and folds, and the `sidebar` view lists the two favourites first

#### Scenario: A locked account
- **WHEN** an encrypted account is locked on the device
- **THEN** the `sidebar` view carries the destinations and their counts, and no project, label or filter name

#### Scenario: A project added elsewhere
- **WHEN** a project is created on the laptop and the tablet syncs
- **THEN** the `sidebar` view lists it in its place without the app being reopened
