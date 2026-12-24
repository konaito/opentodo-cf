## ADDED Requirements

### Requirement: Areas group
An area is a project shown at the top level whose flow is `area` (`project-flow` "Areas"); a sub-project with that flow is not one. The sidebar SHALL list the areas in an Areas group directly under Projects, each project tree whole in one of the two groups: a sub-project is in the group of the project at the top of its tree. The Tasks space SHALL have no Favourites group, and no project, label or view menu SHALL offer to pin.

Each of the two groups SHALL have its own heading, its own way to add, its own fold stored on the device, and its own order. A project moved by dragging, by its menu, by keyboard or by Sort by name SHALL change its place among the top-level projects of its own group only, and SHALL write nothing for the other group; a drag SHALL offer no place in the other group. Folded, Areas SHALL show the number of areas and Projects the number of projects it lists. The counts of the rows SHALL follow the rules of a project row. The find field SHALL search both, projects first, and a group without a match SHALL not be shown, except Projects, which holds the field's button.

The Areas heading SHALL have a button that adds an area at the top level, in every "How you work" mode. While there is no area the heading and the button SHALL stay, with one line that says what goes there; nothing SHALL be created as an example. Changing a top-level project's flow to or from Area SHALL move it, with its sub-projects, to the other group at once. Everything SHALL be computed from local data, so it holds offline and follows other devices after sync.

#### Scenario: Two groups
- **WHEN** the user has the project "Website" and the area "Accounting" with the sub-project "Invoices"
- **THEN** Projects lists "Website", and Areas, under it, lists "Accounting" with "Invoices" inside

#### Scenario: An area-flow sub-project
- **WHEN** "Upkeep", a sub-project of "Website", has the flow Area
- **THEN** it stays under "Website" in Projects

#### Scenario: Reorder one group
- **WHEN** the user moves "Sales" above "Accounting" in Areas
- **THEN** the areas are in the new order on every device after sync, and no project's position was written

#### Scenario: No area yet
- **WHEN** a user on Simple lists has no area
- **THEN** the Areas heading and its add button show with one line naming accounting, contracts and sales as examples, and adding "Accounting" lists it there and opens it

#### Scenario: Change the kind offline
- **WHEN** the device is offline and the user sets the flow of "Website" to Area
- **THEN** it moves to Areas at once, and to Areas on the other devices after sync

## MODIFIED Requirements

### Requirement: Sidebar structure
The sidebar SHALL show, top to bottom: the workspace control (the current workspace's picture and name, opening the workspace switcher, see "Workspace picture") with a search button beside it (search and commands), pinned at the top; then, in one scroller, the primary destinations My turn (`my-turn`), Inbox, Today, Upcoming, Urgent, Anytime, Calendar (Day, Week, Month, Quarter or Plan, as last used) and Views, then a "More" group collapsed by default (Completed, Review, Statistics, Focus, Habits while on, Updates when a project is shared, Locations, Routines, Trash, New view, Ask when available, then Add features while the current workspace has a feature off, opening Settings → Features), then Projects, Areas (see "Areas group"), Labels and Views, each collapsible with its state remembered on the device and its item count on the header while collapsed; then one pinned footer row holding the account (avatar and name, opening the account menu), the assistant launcher when the assistant is available, notifications; then, under it, the brand line (see "Brand line in the sidebar footer"), whose place the sync status takes while it needs attention (see "Sync status is quiet"). Every group, row and count SHALL be those of the current workspace. On a device that has not stored a state for a group, Projects and Areas SHALL start open and Labels and Views SHALL start closed. From 768 px with a fine pointer, More SHALL instead be a row after the primary destinations that opens a menu of those destinations, carrying the same marker on the row. Only the workspace control, and the footer with the day's schedule above it, SHALL be pinned, so promoted destinations never take the scroller's room; on a screen where everything fits, nothing scrolls. The Views group SHALL be shown only once the user has a saved view in the current workspace and the Labels group only once the user has a label there; an empty Views or Labels group shows nothing, not a placeholder sentence.

The primary destinations SHALL be the same eight in every "How you work" mode, within the interface budget of eight (`web/src/app/budget.json`), and SHALL be listed in the user's destination order (`appearance-preferences` "Primary destination order"); the list above gives the default order. All projects is opened from the Projects group's "All" action and `g Shift+P`, not from a ninth destination. Waiting, Someday and Assigned to me are built-in views on the Views page (`custom-views` "Built-in views"); the Loop home, Next, the Daily check and the Calendar's Year are not destinations (their addresses open Today, Anytime, Today and Month).

Counts SHALL follow the user's sidebar counts preference (`appearance-preferences` "Sidebar counts preference").

With the default (Inbox and Today):
- counts SHALL be visible at all times on Inbox, Today, Urgent and collapsed group headers only;
- a project's count SHALL be visible while its row is hovered or focused, and at all times on a coarse pointer;
- view rows and label rows SHALL show no count.

With every count on:
- project, label and saved-view rows SHALL show their open-task count at all times, and no number while the count is zero; dashboards show none;
- on a fine pointer, while such a row is hovered or focused, its menu button SHALL take the count's place without the row growing.

With either choice, Urgent SHALL show its count in a red pill at all times, and nothing at zero; it is the only filled count of open tasks (`urgent` "Urgent count").

Every row that has a count SHALL carry it in its accessible name. The unread badges of shared projects and of Updates are governed by `activity-feed` and are unchanged. The workspace control SHALL carry one accent dot while another workspace has unread updates, with the workspace names in its tooltip and accessible name.

Promoted destinations (`appearance-preferences` "Sidebar destinations preference") SHALL follow the eight and leave the More group. The workspace control is not a destination and SHALL not count against the eight. A stored promotion or order entry naming a destination that no longer exists SHALL be ignored and kept in the row unchanged.

#### Scenario: Default sidebar
- **WHEN** a user with projects, labels, saved views opens the app on a 1280×800 screen on a device that never stored a group state
- **THEN** the workspace control, eight primary destinations and the More group are visible above Projects (open), Areas (open), Labels (closed, "Labels 3") and Views (closed, "Views 2"), the footer is one row that is visible without scrolling, and only the part between the workspace control and the footer scrolls when the project tree is long

#### Scenario: One workspace
- **WHEN** an account that never created a workspace opens the app
- **THEN** the control shows the picture "P" and "Personal" on one line and opens the switcher with the one workspace, "New workspace" and "Manage workspaces"

#### Scenario: Groups follow the workspace
- **WHEN** the user switches from "Personal" (4 projects, 2 labels, 1 filter) to "Work" (6 projects, no labels, no filters)
- **THEN** the Projects group lists Work's six projects, no Labels or Views group is shown and Inbox and Today show Work's counts

#### Scenario: Only two numbers at rest
- **WHEN** the same user has 8 Inbox tasks, 10 due today, projects with open tasks, labels in use and saved views with matches, no open task with priority 1, and nothing is hovered or focused
- **THEN** the only visible counts in the sidebar are "8" on Inbox and "10" on Today (plus the item counts on the closed Labels and Views headers), and the Upcoming and Anytime rows show no number

#### Scenario: Labels are reachable
- **WHEN** the user has forty projects and three labels
- **THEN** scrolling the middle part of the sidebar reaches the Labels group, and nothing inside it scrolls separately

#### Scenario: Promote a destination
- **WHEN** the user turns on "Show in sidebar" for Completed in Settings → Appearance
- **THEN** Completed appears after the eight primary destinations on every device of that user after sync, and leaves the More group

#### Scenario: Collapse a group
- **WHEN** the user has six saved views and collapses the Views group, then reloads the app on the same device
- **THEN** the Views header reads "Views 6" with no rows under it, and on the user's other devices the Views group keeps its own state

#### Scenario: Stored state wins over the default
- **WHEN** the user opened the Labels group on this device before this version, so the device stores it as open, and the app is updated
- **THEN** the Labels group is still open on this device, and a device that never stored a state shows it closed

#### Scenario: Two groups closed
- **WHEN** the user collapses Views and Labels
- **THEN** the Projects group has the whole height of the scroller, and its "All" and add actions still work on the collapsed groups' headers

#### Scenario: More open on a phone
- **WHEN** a user with 25 projects opens the drawer on a 390×640 phone, opens More and swipes up on the drawer
- **THEN** the drawer's scroller, which holds the primary destinations, More and the groups below it, scrolls and reaches the last project, the workspace control and the footer stay in place, and the page behind the drawer does not move

#### Scenario: More on a desktop
- **WHEN** a user on a 1280×600 screen with a mouse selects More
- **THEN** a menu lists the More destinations below the row, the projects keep their place in the scroller, choosing Completed opens it and closes the menu, and the More row is marked current while Completed is open

#### Scenario: No empty groups
- **WHEN** a new account with no saved view and no label opens the app
- **THEN** the sidebar shows no Views or Labels group and no placeholder sentence, and saving a first view brings the Views group back, closed, with its All action and "Views 1" on its header

#### Scenario: Favourites first
- **WHEN** the user pinned a project, a label and a saved view in an earlier version
- **THEN** there is no Favourites group, each is listed once, in its own group in its place, and the stored favourites are unchanged

#### Scenario: Open Loops first sidebar
- **WHEN** a user picks Open Loops first and opens the app on a 1280×800 screen
- **THEN** the primary destinations are My turn, Inbox, Today, Upcoming, Urgent, Anytime, Calendar and Views, as in every mode, and the Review entry is in the More group with its rhythm marker as a dot

#### Scenario: Promotions kept across modes
- **WHEN** a user who promoted Completed switches to Open Loops first and later back to Companion
- **THEN** Completed follows the eight primary destinations in both modes, on every device after sync, and the stored promotion list is unchanged

#### Scenario: A removed destination was promoted
- **WHEN** a user had promoted Loop home, Next and Someday before this version and opens the app
- **THEN** the primary destinations are the eight, Someday is on the Views page, nothing names the Loop home or Next, and the stored promotion list is unchanged

#### Scenario: Unread in another workspace
- **WHEN** the user is in "Personal" and a shared project in "Work" receives activity the user has not seen
- **THEN** the workspace control shows one accent dot, its tooltip reads "Updates in Work", and the dot leaves once the user has seen the updates

#### Scenario: Locations in More
- **WHEN** the user opens the More group, in any "How you work" mode
- **THEN** Locations is listed after Updates and before Trash, and it is never a primary destination

#### Scenario: Rules in More
- **WHEN** the user opens the More group, in any "How you work" mode
- **THEN** Rules (OpenSpec `automation-rules`) is listed after Locations and before Trash, and it is never a primary destination

#### Scenario: Every count on
- **WHEN** the user chose "Every list" for sidebar counts and has "Website launch" (5 open tasks), the label "errand" (3), the view "Waiting" (2), a project with nothing open, and nothing hovered
- **THEN** the rows read "Website launch 5", "errand 3" and "Waiting 2", the empty project shows no number, and each accessible name still states its count

#### Scenario: Menu in the count's place
- **WHEN** every count is on and the user points at "Website launch" with a mouse
- **THEN** the "5" is replaced in the same place by the row's ⋯ button, the row does not grow, and the number comes back when the pointer leaves

#### Scenario: Collapsed parent totals
- **WHEN** every count is on and the user collapses "Home" (2 open tasks) whose sub-projects hold 3 and 4
- **THEN** the "Home" row reads 9, and expanding it shows 2 on "Home" and 3 and 4 on its sub-projects

#### Scenario: Reordered destinations
- **WHEN** a user moved Today above Inbox and Views above Upcoming in Settings → Appearance
- **THEN** the primary destinations read My turn, Today, Inbox, Views, Upcoming, Urgent, Anytime, Calendar on every device after sync, in every "How you work" mode

#### Scenario: Many destinations on a short screen
- **WHEN** a user who promoted every destination and has fourteen projects, labels and saved views opens the app on a 1024×600 screen with a mouse, or opens the drawer on a 390×640 phone
- **THEN** scrolling the sidebar moves the destinations up with the groups and reaches the last project and the last area, each can be clicked, the workspace control and the footer stay on screen, and the page itself does not scroll

### Requirement: Phone drawer
Below 768 px, the menu button at the start of the shell's bar SHALL open a drawer from the left edge, at most 85 percent of the viewport width and at most 20 rem, over a scrim that closes it on tap. The drawer SHALL NOT repeat the tab bar's destinations. It SHALL show, top to bottom, in one scroller: the find field, the primary destinations the tab bar does not hold (the Inbox, Urgent, Anytime, Calendar and Views until the order is changed, in the user's destination order, in every "How you work" mode), the More group, then Projects, Areas, Labels and Views as rows at least 48 px tall following the sidebar's counts and grouping rules; then a pinned footer with the account row (opening Settings, Help, Something isn't working, Keyboard shortcuts and Sign out), the assistant launcher when the assistant is available, notifications and the sync status. Choosing a destination SHALL close the drawer. The drawer SHALL use the sidebar's tones. The page behind the drawer SHALL NOT scroll while it is open.

#### Scenario: No repeated destinations
- **WHEN** a user in Companion mode opens the drawer on a 390 px phone
- **THEN** the Inbox, Urgent, Anytime, Calendar and Views are the first destinations, My turn, Today and Upcoming are not listed, and the More group follows

#### Scenario: Open Loops first on a phone
- **WHEN** a user in Open Loops first mode opens the drawer
- **THEN** it lists the Inbox, Urgent, Anytime, Calendar and Views as in every mode, and My turn, Today and Upcoming are not listed, since the tab bar holds them

#### Scenario: Forty projects
- **WHEN** a user with forty projects opens the drawer and swipes up
- **THEN** the scroller reaches the last project and the Labels and Filters groups, the footer stays in place, and the page behind does not move

#### Scenario: Settings from the drawer
- **WHEN** the user taps the account row in the drawer's footer and chooses Settings
- **THEN** Settings opens and the drawer is closed

#### Scenario: Something isn't working from the drawer
- **WHEN** the user taps the account row in the drawer's footer and chooses Something isn't working
- **THEN** the feedback dialog opens and the drawer is closed

### Requirement: Edit project appearance in the sidebar

The project row menus in Projects and Areas SHALL offer Rename, Icon and Colour in that order to users who may edit the project under the project header's permissions. Changes SHALL use the existing project operations offline and converge per field on sync.

#### Scenario: Rename in the Projects group
- **WHEN** a user chooses Rename from a project row in Projects
- **THEN** the name becomes an editable field in the same row, Enter or leaving the field saves a valid change, and Escape cancels

#### Scenario: Rename a favourite project
- **WHEN** a user chooses Rename from the row of a project that was pinned
- **THEN** the name is edited in the row, as for any project

#### Scenario: Edit from either sidebar group
- **WHEN** a project owner or admin opens a project's menu in Projects or Areas and renames it or chooses an icon or colour
- **THEN** the new value is saved to the same project and shown wherever the project is displayed

#### Scenario: A member cannot edit project metadata
- **WHEN** a project editor or viewer opens either sidebar menu
- **THEN** the menu omits Rename, Icon and Colour

### Requirement: Sidebar rows on touch give the name the room
On a coarse pointer a sidebar row that has a menu (a project, a label, a saved view, a pinned note) SHALL NOT paint its menu button and SHALL NOT keep room for it: the row's name takes the width up to the row's marks and count, which stay. Holding the row still for the touch hold time SHALL tint it, and releasing SHALL open the row's menu, the same menu the button opens, and SHALL NOT open the row; moving the finger before the hold SHALL scroll the list and open nothing, and on a row that can be dragged a move after the hold SHALL drag it as before. A tap SHALL open the row as before. The menu button SHALL remain in the Tab order and in the accessibility tree with its name ("Menu for project Home renovation") at the end of its row: while it has keyboard focus it SHALL show there, over the count, at least 44 by 44 CSS pixels, and Enter or Space SHALL open the menu; while it is not shown it SHALL take no taps. A group heading's own menu and the rows of the Labels and Views pages are not affected. With a fine pointer nothing SHALL change: the button shows on hover and focus as before. Nothing here changes what the menu's items do or write, so it is the same offline.

#### Scenario: A long project name on a tablet
- **WHEN** the project "Home renovation with a rather long project name", shared and with 7 open tasks, is shown in the 256 px sidebar at 768 px on a touch screen
- **THEN** its row shows no menu button, its name runs up to the members mark and the count, and at least six more characters of the name show than with the button

#### Scenario: Hold opens the menu
- **WHEN** the user holds a project's row in the phone drawer until it tints, and lifts the finger
- **THEN** the project's menu opens, the project is not opened and the drawer stays open

#### Scenario: Tap and scroll
- **WHEN** the user taps a project's row, and on another visit drags a finger over the rows
- **THEN** the tap opens the project and the drag scrolls the list, and neither opens a menu

#### Scenario: Keyboard on a touch device
- **WHEN** a user with a keyboard attached to a tablet presses Tab on a project's row
- **THEN** the row's menu button shows at the end of the row with the focus ring, and Enter opens the menu

#### Scenario: Screen reader on touch
- **WHEN** a screen reader user on a phone moves past a project's row in the drawer
- **THEN** the next item is the button "Menu for project", named after the project, and activating it opens the menu

#### Scenario: Mouse
- **WHEN** the same sidebar is shown at 1280 px with a mouse
- **THEN** every row looks and behaves as before: the menu button appears on hover and on focus

## REMOVED Requirements

### Requirement: Favourites group

**Reason**: The sidebar shows projects and areas in its place (konaito/opentodo-cf#1), and a pinned project, label or view was already listed in its own group.

**Migration**: Nothing is written or deleted: the favourites list and a view's pinned flag stay stored, synced and writable (`appearance-preferences` "Favourites preference"). Pinned projects are in Projects or Areas, pinned labels in Labels, pinned views in Views, pinned built-in views on the Views page, and pinned notes in the Notes space.
