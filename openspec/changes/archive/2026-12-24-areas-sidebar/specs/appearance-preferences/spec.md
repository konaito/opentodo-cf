## MODIFIED Requirements

### Requirement: Sidebar destinations preference
Each user SHALL have a synced list of promoted destinations, shown after the eight primary sidebar items. Any of these can be promoted: Completed, Updates, Trash, New view, Focus and Review. A promoted Review SHALL keep its due marker and tooltip (`weekly-review` "Rhythm markers") among the primary items, and SHALL be left out of the primary items and of the Appearance list while the workspace has the Reviews feature off, as Focus is with Focus off; the stored entry SHALL be kept. The default is empty. Settings → Appearance SHALL offer one switch per destination, in every "How you work" mode. A client SHALL ignore unknown entries and keep the stored value unchanged. An entry written before this version for a place that is no longer a destination (Loop home, Next, Anytime, Waiting, Someday, Assigned to me, Habits) SHALL be ignored the same way and kept; Anytime is a primary destination, Habits is a sidebar space (`app-shell` "Sidebar spaces") and Waiting, Someday and Assigned to me are built-in views on the Views page (`custom-views` "Built-in views").

#### Scenario: Promote Someday
- **WHEN** the user opens Settings → Appearance after this change
- **THEN** Someday has no switch, since it is a built-in view on the Views page, and turning on Completed lists Completed after Views in the primary items on every device after sync

#### Scenario: Older client
- **WHEN** a client that predates this change receives a promotion list containing `trash`
- **THEN** it shows Trash as before and keeps the stored value unchanged

#### Scenario: Open Loops first
- **WHEN** a user in `first` mode opens Settings → Appearance
- **THEN** the destination switches work as in every other mode, and no sentence says that the method arranges the sidebar

#### Scenario: Companion promotes Next
- **WHEN** a user's stored list holds `next` from an earlier version
- **THEN** no Next destination is shown, Anytime is among the eight primary destinations, and the stored value is kept unchanged

#### Scenario: A promoted Someday from before
- **WHEN** a user's stored list is `next,someday` from an earlier version
- **THEN** the sidebar shows the eight primary destinations, Someday is on the Views page, and nothing is written

#### Scenario: Promote Focus
- **WHEN** the user turns on Focus in Settings → Appearance
- **THEN** Focus is listed among the primary items on every device after sync, and a client that predates this change ignores the `focus` entry and keeps the stored value unchanged

#### Scenario: A promoted Habits from before
- **WHEN** a user's stored list is `focus,habits` from an earlier version
- **THEN** Focus is among the primary items, Habits is not, Appearance has no Habits switch, the Habits space is in the switch, and nothing is written; a client that predates this change still shows Habits promoted

#### Scenario: Promote Review
- **WHEN** the user turns on Review in Settings → Appearance while a weekly review is due
- **THEN** Review is listed among the primary items with its due dot on every device after sync, More no longer lists it, and a client that predates this change ignores the `review` entry and keeps the stored value unchanged

#### Scenario: Reviews off
- **WHEN** Review is promoted and the workspace turns the Reviews feature off
- **THEN** Review is neither among the primary items nor in the Appearance list, and the stored promotion is kept for when Reviews is on again

### Requirement: Favourites preference
Each user SHALL have a synced, ordered list of favourites, each an entry naming a kind (project, label, saved filter or standalone note) and an id, stored and synced like the promoted destinations as an additive preference; the default is empty. A client SHALL ignore entries of an unknown kind or whose item is missing, archived or deleted, and keep the stored value unchanged. A saved filter whose own pinned flag is set SHALL be treated as a favourite even when the list does not name it, after the listed entries. The web app SHALL show the list as the pinned notes of the Notes space only, and SHALL keep every other entry stored and synced, so older clients, the native sidebar, the REST API, agents and routines read and write it as before.

#### Scenario: Pin on two devices
- **WHEN** the user pins a project on a laptop
- **THEN** the list names the project there at once and on the user's phone after sync, in the same position

#### Scenario: Unknown kind from a newer device
- **WHEN** a device receives a favourites list containing an entry of a kind it does not know
- **THEN** it shows the entries it knows, keeps the stored value unchanged, and a later write from this device preserves the unknown entry

#### Scenario: Filter pinned on an older device
- **WHEN** an older device sets a saved filter's pinned flag without writing the favourites list
- **THEN** a client that shows favourites lists the filter after the listed entries, and unpinning it clears the flag and removes it from the list

#### Scenario: Concurrent pins converge
- **WHEN** two devices pin different projects while offline and then sync
- **THEN** both devices hold the same list, the later write's order winning for the list and no project duplicated

#### Scenario: Pinned note on a 1.0 device
- **WHEN** a 1.0 device receives a favourites list holding a pinned note and then pins a project
- **THEN** the list it writes still holds the note entry, and devices with this change keep showing the note as pinned
