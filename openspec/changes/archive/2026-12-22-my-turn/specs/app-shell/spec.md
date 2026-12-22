## MODIFIED Requirements

### Requirement: Sidebar structure
The sidebar SHALL show, top to bottom: the workspace control (the current workspace's picture and name, opening the workspace switcher, see "Workspace picture") with a search button beside it (search and commands), pinned at the top; then, in one scroller, the primary destinations My turn (`my-turn`), Inbox, Today, Upcoming, Anytime, Calendar (Day, Week, Month, Quarter or Plan, as last used) and Views, then a "More" group collapsed by default (Completed, Review, Statistics, Focus, Habits while on, Updates when a project is shared, Locations, Routines, Trash, New view, Ask when available, then Add features while the current workspace has a feature off, opening Settings → Features), the Favourites group when the user has pinned anything in the current workspace, then Projects, Labels and Views, each collapsible with its state remembered on the device and its item count on the header while collapsed; then one pinned footer row holding the account (avatar and name, opening the account menu), the assistant launcher when the assistant is available, notifications; then, under it, the brand line (see "Brand line in the sidebar footer"), whose place the sync status takes while it needs attention (see "Sync status is quiet"). Every group, row and count SHALL be those of the current workspace. On a device that has not stored a state for a group, Projects SHALL start open and Labels and Views SHALL start closed. From 768 px with a fine pointer, More SHALL instead be a row after the primary destinations that opens a menu of those destinations, carrying the same marker on the row. Only the workspace control, and the footer with the day's schedule above it, SHALL be pinned, so promoted destinations never take the scroller's room; on a screen where everything fits, nothing scrolls. The Views group SHALL be shown only once the user has a saved view in the current workspace and the Labels group only once the user has a label there; an empty group shows nothing, not a placeholder sentence.

The primary destinations SHALL be the same seven in every "How you work" mode, within the interface budget of seven (`web/src/app/budget.json`), and SHALL be listed in the user's destination order (`appearance-preferences` "Primary destination order"); the list above gives the default order. All projects is opened from the Projects group's "All" action and `g Shift+P`, not from an eighth destination. Waiting, Someday and Assigned to me are built-in views on the Views page (`custom-views` "Built-in views"), pinned to Favourites like any view; the Loop home, Next, the Daily check and the Calendar's Year are not destinations (their addresses open Today, Anytime, Today and Month).

Counts SHALL follow the user's sidebar counts preference (`appearance-preferences` "Sidebar counts preference").

With the default (Inbox and Today):
- counts SHALL be visible at all times on Inbox, Today and collapsed group headers only;
- a project's count SHALL be visible while its row is hovered or focused, and at all times on a coarse pointer;
- favourites follow the rule of their own kind;
- view rows and label rows SHALL show no count.

With every count on:
- project, label and saved-view rows and their favourites SHALL show their open-task count at all times, and no number while the count is zero; dashboards show none;
- on a fine pointer, while such a row is hovered or focused, its menu button SHALL take the count's place without the row growing.

Every row that has a count SHALL carry it in its accessible name. The unread badges of shared projects and of Updates are governed by `activity-feed` and are unchanged. The workspace control SHALL carry one accent dot while another workspace has unread updates, with the workspace names in its tooltip and accessible name.

Promoted destinations (`appearance-preferences` "Sidebar destinations preference") SHALL follow the seven and leave the More group. The workspace control is not a destination and SHALL not count against the seven. A stored promotion or order entry naming a destination that no longer exists SHALL be ignored and kept in the row unchanged.

#### Scenario: Default sidebar
- **WHEN** a user with projects, labels, saved views and no favourites opens the app on a 1280×800 screen on a device that never stored a group state
- **THEN** the workspace control, seven primary destinations and the More group are visible above Projects (open), Labels (closed, "Labels 3") and Views (closed, "Views 2"), no Favourites group is shown, the footer is one row that is visible without scrolling, and only the part between the workspace control and the footer scrolls when the project tree is long

#### Scenario: One workspace
- **WHEN** an account that never created a workspace opens the app
- **THEN** the control shows the picture "P" and "Personal" on one line and opens the switcher with the one workspace, "New workspace" and "Manage workspaces"

#### Scenario: Groups follow the workspace
- **WHEN** the user switches from "Personal" (4 projects, 2 labels, 1 filter) to "Work" (6 projects, no labels, no filters)
- **THEN** the Projects group lists Work's six projects, no Labels or Views group is shown, the Favourites group shows Work's pinned items or nothing, and Inbox and Today show Work's counts

#### Scenario: Only two numbers at rest
- **WHEN** the same user has 8 Inbox tasks, 10 due today, projects with open tasks, labels in use and saved views with matches, and nothing is hovered or focused
- **THEN** the only visible counts in the sidebar are "8" on Inbox and "10" on Today (plus the item counts on the closed Labels and Views headers), and the Upcoming and Anytime rows show no number

#### Scenario: Labels are reachable
- **WHEN** the user has forty projects and three labels
- **THEN** scrolling the middle part of the sidebar reaches the Labels group, and nothing inside it scrolls separately

#### Scenario: Promote a destination
- **WHEN** the user turns on "Show in sidebar" for Completed in Settings → Appearance
- **THEN** Completed appears after the seven primary destinations on every device of that user after sync, and leaves the More group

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
- **WHEN** the user has pinned a project, a label and a saved view
- **THEN** the Favourites group is the first group of the scroller, above Projects, the pinned project's count appears on hover and the pinned label and view show no count, and the Labels and Views groups are collapsed on a device that never stored a group state

#### Scenario: Open Loops first sidebar
- **WHEN** a user picks Open Loops first and opens the app on a 1280×800 screen
- **THEN** the primary destinations are My turn, Inbox, Today, Upcoming, Anytime, Calendar and Views, as in every mode, and the Review entry is in the More group with its rhythm marker as a dot

#### Scenario: Promotions kept across modes
- **WHEN** a user who promoted Completed switches to Open Loops first and later back to Companion
- **THEN** Completed follows the seven primary destinations in both modes, on every device after sync, and the stored promotion list is unchanged

#### Scenario: A removed destination was promoted
- **WHEN** a user had promoted Loop home, Next and Someday before this version and opens the app
- **THEN** the primary destinations are the seven, Someday is listed in the Favourites group as a pinned built-in view, nothing names the Loop home or Next, and the stored promotion list is unchanged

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
- **THEN** the primary destinations read Today, Inbox, Views, Upcoming, Anytime, Calendar on every device after sync, in every "How you work" mode

#### Scenario: Many destinations on a short screen
- **WHEN** a user who promoted every destination, pinned favourites and has fourteen projects, labels and saved views opens the app on a 1024×600 screen with a mouse, or opens the drawer on a 390×640 phone
- **THEN** scrolling the sidebar moves the destinations up with the groups and reaches the last favourite and the last project, each can be clicked, the workspace control and the footer stay on screen, and the page itself does not scroll

### Requirement: Phone navigation
Below 768 px the shell SHALL show a bottom tab bar with three lists, then Projects. With no stored destination order the lists SHALL be My turn, Today and Upcoming, and the Inbox is in the drawer; with one they SHALL be the first three of My turn, Inbox, Today and Upcoming in that order (`appearance-preferences` "Primary destination order"), so an order stored before My turn existed keeps its tabs. Projects SHALL stay last, is current on the Projects page and on any project, and the bar SHALL NOT gain further destinations. Each tab SHALL show only its icon, with its name as its accessible name. Search SHALL sit at the top-left of the bar of the four tab screens, beside the menu button, and SHALL open the search palette. The phone drawer opens from the shell bar's menu button (see "Phone drawer"). The bar SHALL float as a rounded capsule inset from the sides and above the bottom safe area, with the content scrolling on under it. The bar SHALL mark the current tab with its icon in the accent on a raised pill, and a round add button beside the bar's end, at its height, SHALL open quick add as a bottom sheet with the keyboard up; where the button is not offered the bar SHALL take its place. The bar and the button SHALL hide while a sheet is open and on the task page, which has its own bar with Back and the task's menu; the next and previous task are items of that menu. Tabs SHALL be at least 48 px tall and SHALL respect the bottom safe area. Every list SHALL reserve the bar's and the button's footprint under its last row, so neither covers a row or its metadata at the end of the list. The bar and the button SHALL stay in place while the content scrolls, at full size, without moving or animating. The Inbox tab, while the bar holds it, and the Today tab SHALL show their open counts, the numbers the drawer shows, on the tab's icon, hidden at zero and on the current tab, whose screen already shows its tasks, and the count SHALL be part of the tab's accessible name while it shows. The content scrolling under the bar SHALL fade into the page's background behind it, so a row's text does not show through the bar. A hold on the Today tab SHALL open the first open task due today at a time still ahead (Today itself when there is none), and a hold on the Inbox tab SHALL open the Inbox with quick add open; a tap keeps its meaning. This is presentation only; every action behind the bar and the button is the same local operation offline.

#### Scenario: Two taps to any primary view
- **WHEN** the user is in a project on a phone and taps Today in the bar
- **THEN** Today opens without the drawer

#### Scenario: Four tabs
- **WHEN** My turn is open on a 390 px phone and the user has never reordered destinations
- **THEN** the tab bar shows the icons of My turn, Today, Upcoming and Projects in that order, and only the My turn icon is in the accent, on a raised pill

#### Scenario: Tab order follows the sidebar
- **WHEN** the user stored the order Today, Inbox, Upcoming before My turn existed and opens the app on a 390 px phone
- **THEN** the tab bar shows Today, Inbox, Upcoming and Projects, and Projects is last

#### Scenario: Add from anywhere
- **WHEN** the user taps the add button beside the tab bar in Upcoming
- **THEN** quick add opens as a bottom sheet with its field focused and the Upcoming default date applied, and the list stays visible above the keyboard

#### Scenario: The last row is readable
- **WHEN** a list of twenty tasks is scrolled to its end on a 390×844 phone
- **THEN** the last row's title and metadata are fully visible above the tab bar and the add button, and nothing is under either

#### Scenario: The bar minimises while reading
- **WHEN** the user scrolls a long list down by 300 px on a phone
- **THEN** the tab bar does not minimise: it keeps its full height, and the add button stays in its place beside it

#### Scenario: Reduced motion keeps the bar
- **WHEN** reduced motion is requested and the user scrolls a long list down
- **THEN** the tab bar and the add button do not move

#### Scenario: The bar floats over the list
- **WHEN** a long list is open on a 390×844 phone and the user scrolls it
- **THEN** the rows pass under the tab bar, which keeps 8 px between itself and the bottom safe area and 12 px from each side, and the add button sits at the bar's end on the same baseline

#### Scenario: Counts on the tabs
- **WHEN** the Inbox has 5 open tasks and Today 3 on a phone
- **THEN** the Inbox tab shows 5 and the Today tab 3 on their icons, and their accessible names include the counts

#### Scenario: Hold Today
- **WHEN** the person holds the Today tab for half a second at 10:00 while "Send the invoice" is the first open task due today at a time after 10:00
- **THEN** the page of "Send the invoice" opens

#### Scenario: The current tab has no count
- **WHEN** Today is open on a phone with five open tasks in the Inbox and three for today
- **THEN** the Inbox tab shows 5 and the Today tab shows no count

#### Scenario: Search from a tab screen
- **WHEN** Today is open on a phone and the user taps Search at the top-left
- **THEN** the search palette opens

#### Scenario: Projects stays current inside a project
- **WHEN** the user opens a project from the Projects tab on a phone
- **THEN** the Projects tab is still marked current

### Requirement: Phone drawer
Below 768 px, the menu button at the start of the shell's bar SHALL open a drawer from the left edge, at most 85 percent of the viewport width and at most 20 rem, over a scrim that closes it on tap. The drawer SHALL NOT repeat the tab bar's destinations. It SHALL show, top to bottom, in one scroller: the find field, the primary destinations the tab bar does not hold (the Inbox, Anytime, Calendar and Views until the order is changed, in the user's destination order, in every "How you work" mode), the More group, then Favourites, Projects, Labels and Filters as rows at least 48 px tall following the sidebar's counts and grouping rules; then a pinned footer with the account row (opening Settings, Help, Something isn't working, Keyboard shortcuts and Sign out), the assistant launcher when the assistant is available, notifications and the sync status. Choosing a destination SHALL close the drawer. The drawer SHALL use the sidebar's tones. The page behind the drawer SHALL NOT scroll while it is open.

#### Scenario: No repeated destinations
- **WHEN** a user in Companion mode opens the drawer on a 390 px phone
- **THEN** the Inbox, Anytime, Calendar and Views are the first destinations, My turn, Today and Upcoming are not listed, and the More group follows

#### Scenario: Open Loops first on a phone
- **WHEN** a user in Open Loops first mode opens the drawer
- **THEN** it lists the Inbox, Anytime, Calendar and Views as in every mode, and My turn, Today and Upcoming are not listed, since the tab bar holds them

#### Scenario: Forty projects
- **WHEN** a user with forty projects opens the drawer and swipes up
- **THEN** the scroller reaches the last project and the Labels and Filters groups, the footer stays in place, and the page behind does not move

#### Scenario: Settings from the drawer
- **WHEN** the user taps the account row in the drawer's footer and chooses Settings
- **THEN** Settings opens and the drawer is closed

#### Scenario: Something isn't working from the drawer
- **WHEN** the user taps the account row in the drawer's footer and chooses Something isn't working
- **THEN** the feedback dialog opens and the drawer is closed

### Requirement: Focus in the More group
The More group SHALL list Focus after Statistics, in every "How you work" mode, opening `/focus`. Focus SHALL be promotable to the primary destinations through the sidebar destinations preference, except in Open Loops first, where it stays in More. It SHALL show no count and no marker.

#### Scenario: Listed in More
- **WHEN** the user opens the More group, in any mode
- **THEN** Focus is listed after Statistics and opens the Focus screen with today's focus or the task picker

#### Scenario: Promoted
- **WHEN** a Companion user turns on "Show in sidebar" for Focus in Settings → Appearance
- **THEN** Focus appears among the primary destinations on every device after sync and leaves the More group

#### Scenario: Open Loops first
- **WHEN** the same user switches to Open Loops first
- **THEN** Focus is back in the More group, the seven primary destinations are unchanged, and the promotion is kept for a later switch back

### Requirement: Sidebar spaces
The sidebar SHALL have up to three spaces, Tasks, Notes and Habits, in that order, each shown only while its feature is on (Tasks always), chosen with the space switch under the workspace control, which is not a destination and does not count against the seven primary destinations; with fewer than two spaces on, the switch SHALL NOT be shown. In the Tasks space the sidebar SHALL be as "Sidebar structure" describes. In the Notes space the primary destinations and the groups SHALL be replaced by **All notes** (opening `/notes`), a **Pinned** group listing the user's pinned standalone notes of the current workspace in the favourites order, and a **Recent** group listing the five most recently changed standalone notes that are not pinned; each note row SHALL show the note icon and the title (when the title is empty, the note's first line of words without its Markdown, and "Untitled note" when it has none) and open the note. In the Habits space they SHALL be replaced by **Habits** (opening `/habits`), one group per part of the day that has an open habit (Morning, Afternoon, This Evening, then Any time), and a folded **Graduated** group when a habit has graduated; each habit row SHALL show the habit's colour, its title on one line and a mark for today's check-in (done, or due today, or nothing when today has no occurrence), and SHALL open the habit's page. The workspace control, search, the schedule and the footer SHALL be the same in every space. Choosing a space SHALL open its home (Tasks: the device's start view; Notes: `/notes`; Habits: `/habits`); choosing the space already shown SHALL do nothing. The space SHALL be kept on the device only, never synced; when storage is unavailable it SHALL hold for the visit, and a stored space that is off SHALL read as Tasks. Opening the Notes page or a note, by any means, SHALL show the Notes space; opening the Habits screen or a habit's page SHALL show the Habits space; opening a task, a project, a label, a view or any other task screen SHALL show the Tasks space; Settings, Help, Import, the theme editor, the Assistant page and the Trash SHALL keep the space as it was. In the icon rail the switch SHALL be one icon per space, stacked and named in their tooltips; in the phone drawer it SHALL be at the top, under the workspace control; the phone tab bar SHALL be the same in every space. Every space reads local data only, so it works offline, and its rows follow pins, renames, new notes, new habits and check-ins from other devices after sync.

#### Scenario: Switch to Notes
- **WHEN** the user in Today selects Notes in the sidebar's switch
- **THEN** the Notes page opens, the sidebar shows All notes, Pinned and Recent instead of the task destinations and projects, and the workspace control and footer stay where they were

#### Scenario: Back to Tasks
- **WHEN** the user whose start view is Today selects Tasks while a note is open
- **THEN** Today opens and the sidebar shows the task destinations and groups as before

#### Scenario: Switch to Habits
- **WHEN** the user has "Run" (Morning, done today), "Read" (This Evening, due today) and a graduated "Floss", and selects Habits in the switch
- **THEN** the Habits screen opens, and the sidebar shows Habits, a Morning group with Run marked done, a This Evening group with Read marked due, and a folded Graduated group with Floss

#### Scenario: A habit from the sidebar
- **WHEN** the user in the Habits space selects Read in the sidebar
- **THEN** Read's habit page opens and the Habits space stays shown

#### Scenario: A link to a task
- **WHEN** the user in the Notes space follows a link in a note to a task
- **THEN** the task opens and the sidebar shows the Tasks space; Back returns to the note and the Notes space

#### Scenario: A note from the palette
- **WHEN** the user in the Tasks space opens a note from the search and command palette
- **THEN** the note opens and the sidebar shows the Notes space

#### Scenario: A habit in a task list
- **WHEN** the user in the Tasks space checks in a habit from Today's habits strip
- **THEN** the sidebar still shows the Tasks space

#### Scenario: Settings keeps the space
- **WHEN** the user in the Habits space opens Settings
- **THEN** the sidebar still shows the Habits space

#### Scenario: Remembered on the device
- **WHEN** the user leaves the app in the Notes space on a laptop and reloads it at `/settings`
- **THEN** the sidebar shows the Notes space on the laptop, and the user's phone keeps its own space

#### Scenario: A stored space that is off
- **WHEN** the device stored the Habits space and the user then turned Habits off
- **THEN** the sidebar shows the Tasks space and the switch has no Habits option

#### Scenario: Pinned and recent
- **WHEN** the user has pinned "Wi-Fi" and "Packing list" and edited "Trip" a minute ago
- **THEN** the Notes space lists "Wi-Fi" and "Packing list" under Pinned in the pinned order and "Trip" first under Recent, and a pin made on another device appears after sync

#### Scenario: A check-in on another device
- **WHEN** the user checks in Read on the phone while the laptop shows the Habits space
- **THEN** Read's row on the laptop shows the done mark after sync

#### Scenario: Phone drawer
- **WHEN** the user on a 390 px phone opens the drawer
- **THEN** the switch is at the top of the drawer under the workspace control, and the tab bar below the page reads My turn, Today, Upcoming and Projects in every space

#### Scenario: Offline
- **WHEN** the device is offline and the user switches to Notes, then to Habits
- **THEN** each space and its home show from local data with no request
