## MODIFIED Requirements

### Requirement: Areas
A top-level project whose flow is `area` is an area, listed in the sidebar's Areas group and in the Areas section of a phone's Projects tab (`app-shell` "Areas group", `phone-ui` "The Projects tab as cards"); this holds for no sub-project. A project whose flow is `area` SHALL behave as a parallel project for availability. It SHALL:
- show no progress ring or percentage
- never be listed as without a next action
- never be graded Quiet (see `statistics` and `method-views`)

Its sub-projects keep their own flows. An area SHALL be shown with the same name, colour and icon as any project; on the All projects page its Progress cell SHALL read "Area".

#### Scenario: Ongoing list
- **WHEN** "Home" is an area with eight open tasks and no change for three weeks
- **THEN** All projects shows "Area" in its progress column and no Quiet word, and the weekly review does not list it as without a next action

#### Scenario: Sub-project of an area
- **WHEN** the area "Home" has the sequential sub-project "Kitchen renovation"
- **THEN** "Kitchen renovation" shows its progress and offers one step at a time

#### Scenario: An area in the Trash
- **WHEN** the user deletes the area "Accounting" with four tasks and later restores it
- **THEN** its tasks are hidden while it is in the Trash, and both are back in Areas after the restore
