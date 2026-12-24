## MODIFIED Requirements

### Requirement: Settings copy inventory
Every settings card SHALL show the one-line English description listed in the scenarios below in place of its text at the time of this change (length in characters in the "Before" column; "new" marks a card or row added by a change that landed after this change was planned: lean-chrome, calm-rows, day-boundary, sidebar-favourites, focus-mode and discord-community). Rows, options and notices over the limit, and labels over 4 words, are listed with their cards; a label in the "Card" column after "›" is the row's new label when it changed. Cards and rows not listed keep their text, which is already within the limit. The five other shipped languages SHALL carry the same meaning within 120 characters. The account menu in the sidebar footer (quiet-sidebar) and the time-tracking and task-origin changes add no settings card.

#### Scenario: Account cards
- **WHEN** a user opens `/settings/account`
- **THEN** each card reads as follows:

| Card | Before | After |
| --- | --- | --- |
| Profile | no description | no description |
| How you work | 129 | How much the app shows its method, Open Loops. Synced; never changes a task. · Learn the method (the existing link; no Learn more) |
| How you work › Lists only | 52 | OpenTodo as a plain task app, with no method words. |
| How you work › Companion | 85 | Your sidebar as it is; screens name the move they serve. |
| How you work › Open Loops first | 97 | The Loop home first, a sidebar by the Places, a daily check. |
| How you work › Show the start guide again (new, a button) | no description | unchanged; not offered on a demo instance |
| Session | 40 | This device is signed in to your server. |
| Session › Sign out here (was "Sign out of this device", 5 words) | 100 | Clears your tasks from this device after uploading unsynced changes. |
| Session › Sign out (instead of Sign out here, where the sign-in is shared with other devices and apps) | new | Uploads changes, then clears your tasks here. Other devices and apps are signed out too. |
| Session › Sign out everywhere | 102 | Every device, plus your API tokens and app passwords. |
| Password | 107 | Changing it signs out your other sessions; this one stays signed in. · Learn more |
| Two-factor authentication | 196 | A six-digit code from an authenticator app after your password. · Learn more |
| Two-factor authentication › Turn off | 97 / 76 | Required by the server owner for your account, so it cannot be turned off. / Sign-in needs only your password; remembered browsers are forgotten. |
| Passkeys | 173 | Sign in with your fingerprint, face or PIN instead of your password. · Learn more |
| Passkeys › wrong-address notice | 125 | Passkeys will not work at {host}: open the app at {link}, or set {variable} to {url}. |
| Linked accounts | 103 / 89 | Sign in with {name} instead of a password. / Single sign-on is off on this server; your links are kept. · Learn more |
| End-to-end encryption | 133 | Your task text is encrypted on your devices before it syncs. · Learn more |
| Recent activity | 160 | Sign-ins and token changes from the last 90 days; revoke tokens if one is not yours. · Learn more |

#### Scenario: Appearance and General cards
- **WHEN** a user opens `/settings/appearance` and `/settings/general`
- **THEN** each card reads as follows:

| Card | Before | After |
| --- | --- | --- |
| Appearance | 137 | Light or dark, colour and row density, on all your devices. · Learn more |
| Appearance › Density | 110 | Compact tightens rows, headers and the sidebar; touch targets stay full size. |
| Appearance › Rows (new) | 144 | Calm leaves out what the view says and keeps counts quiet; Detailed shows every chip. |
| Sidebar | 137 / 156 | Pick which More destinations sit next to Inbox, Today, Upcoming and Calendar. / Open Loops first arranges the sidebar; these choices apply in the other modes. · Learn more |
| Language | 75 | The language of the app on all your devices. Tasks are not translated. · Learn more |
| Language › load-failure notice | 148 | This language could not be loaded; your choice applies once it can be. |
| Start view | 89 | The view this device opens on. Not synced. · Learn more |
| Date and time | 97 | How dates and times look and where weeks start, on all your devices. · Learn more |
| Date and time › Week starts on (was "First day of the week", 5 words) | no description | no description |
| Date and time › My day starts at (new) | 55 | unchanged: Work done before this time counts for the previous day. |
| Calendar | 140 (with two key badges) | Working hours and day length for Day and Week, on this device. · Learn more |
| Keyboard | 59 | Every action has a shortcut; press ? to list them. · Learn more |
| Keyboard › Show shortcut hints | 136 | Print the keys in the app itself, not only in tooltips. This device only. |
| Keyboard › Vim keybindings | 121 | Normal, Insert and Command modes with counts, {kbd}, {kbd2} and {kbd3}. This device only. |
| Focus (new) | 99 | The Focus timer: mode, lengths, breaks and sound. Synced to your devices. · Learn more (replaces its last-row "How Focus works" button) |
| Focus › Timer mode | 117 | Pomodoro alternates work and breaks, Flowtime counts up, Countdown runs a set length. |
| Focus › Start work automatically (was "Start the next session automatically", 5 words) | no description | no description |

#### Scenario: Notifications, Capture and About cards
- **WHEN** a user opens `/settings/notifications`, `/settings/capture` and `/settings/about`
- **THEN** each card reads as follows:

| Card | Before | After |
| --- | --- | --- |
| Notifications | 147 | Get reminders while the app is closed. Each device decides for itself. · Learn more |
| Notifications › Include task titles | 215 | Off: the push carries only encrypted ids and this device adds the title. |
| Weekly digest | 149 | An email on your review day with last week's numbers and what is due. · Learn more |
| Weekly digest › Email me the digest (was "Email me a weekly digest", 5 words) | 85 | It names your tasks and projects and goes to your account’s email address. |
| Quick add | 63 | How quick add reads what you type, on this device. · Learn more |
| Quick add › Parse natural language | 142 | Dates and times, {project}, {label}, {p1}–{p4} and {estimate}; "quotes" keep text as is. |
| Voice capture | 63 | Speak a task instead of typing it, on this device. · Learn more |
| Voice capture › Dictate tasks (was "Dictate tasks into quick add", 5 words) | 197 / 112 | A microphone in quick add, or {kbd}; nothing is saved until you press Enter. / This browser has no speech recognition, so voice capture is not available here. |
| Capture | 56 | Save pages and selected text from your browser as tasks. · Learn more |
| Capture › Bookmarklet | 218 | Drag Add to OpenTodo to your bookmarks bar, then click it on any page. |
| Email to task | 175 | Send any email to your personal address and it becomes an Inbox task. · Learn more |
| Email to task › Your address | 152 | Keep it private: anyone who knows it can add tasks. If it leaks, make a new one. |
| About OpenTodo | 80 / 59 | OpenTodo {version} · free and open source · no tracking, no telemetry. (no Learn more) |
| About › Feedback and problems (was "Share feedback or report a problem", 6 words) | 47 | unchanged: Open an issue on GitHub. Every report is read. |
| About › Community (new, from discord-community) | 63 | unchanged: Questions, ideas and other people who use OpenTodo, on Discord. |
| Support OpenTodo | 111 | No paid plan: if it saves you a subscription, a coffee helps. |

#### Scenario: Integrations and Data cards
- **WHEN** a user opens `/settings/integrations` and `/settings/data`
- **THEN** each card reads as follows:

| Card | Before | After |
| --- | --- | --- |
| Calendar apps (CalDAV) | 124 | Sync your tasks with calendar and reminder apps; each project is a list. · Learn more |
| Calendar apps › On this server (was "Calendar apps on this server", 5 words) | 40 / 35 | unchanged: Let calendar apps sync with this server. / Ask the server owner to turn it on. |
| Calendar feeds | 119 | Other calendars in Day and Week, and your tasks in a calendar app. · Learn more |
| Calendar feeds › On this server (was "Calendar feeds on this server", 5 words) | 164 | People can subscribe to calendar addresses and get a private feed of their tasks. |
| Webhooks | 134 | Notify any HTTP endpoint when tasks and projects change. Requests are signed. · Learn more |
| Webhooks › Allow private network targets | 158 | For receivers on your LAN or this machine. Leave off on a public server. |
| API tokens | 67 | For scripts, the ot command and AI assistants. Sent as {header}. · Learn more |
| Assistant | 284 | Plan and change your tasks by talking. Every change is proposed for review. · Learn more |
| Assistant › Small changes without review (was "Apply small changes without review (this device)", 7 words) | 153 | This device: up to 3 existing tasks, done, dates, priority or labels. Undo appears. |
| AI assistants (MCP) | 174 | Let an MCP assistant read your tasks with a token; read-only by default. · Learn more |
| AI assistants › Allow AI assistants (was "Allow AI assistants (MCP endpoint)", 5 words) | 104 / 59 | Every account can connect an assistant with its own token. / The endpoint answers “not found” until turned on. |
| AI assistants › Assistants may make changes (was "AI assistants may make changes", 5 words) | 116 / 76 | People can let an assistant with a dedicated token change their tasks. / Assistants can only read, whatever people choose. |
| AI assistants › Changes to my tasks (was "Allow AI assistants to make changes to my tasks", 9 words) | 430 plus two more sentences | An assistant with a token for changes can edit your tasks; you can undo each one. / No effect yet: the server owner has not allowed assistants to make changes. |
| Your data | 63 | Everything you see is stored on this device and on your server. · Learn more |
| Your data › Export | 115 | Everything you can see as one JSON file, including the Trash. |
| Your data › Import | 92 | An OpenTodo export, a CSV file or another app’s JSON export; open it with {kbd}. |
| Projects | 60 | Deleted items stay in the Trash until restored or purged. · Learn more |
| Projects › Archived projects (new, from sidebar-favourites) | 60 | unchanged: Listed on the All projects page, where each can be restored. |

#### Scenario: People and Server cards
- **WHEN** the owner opens `/settings/people` and `/settings/server`
- **THEN** each card reads as follows:

| Card | Before | After |
| --- | --- | --- |
| Users | 212 | Everyone with an account; you manage every account and choose admins. / Everyone with an account; admins can deactivate, reset and delete members. · Learn more |
| Members | 78 | Invite someone with a single-use link; sign-up stays closed. · Learn more |
| Two-factor policy | 159 | Who must use two-factor authentication. API tokens are never affected. · Learn more |
| Single sign-on | 170 | Sign in with an OpenID Connect provider you run; only that issuer is contacted. · Learn more |
| Project invite links | 157 | Whether project links can also create accounts for new people. · Learn more |
| Project invite links › Invite new people (was "Members can invite new people with project links", 8 words) | 154 | Off: members' links only work for people who already have an account. |
| Backups | 170 | Scheduled copies of the whole server to a folder, S3 or WebDAV, restored here. · Learn more |
| Attachments | 116 | Files on tasks and comments, stored under the data directory and backed up. · Learn more |
| Outgoing email | 117 | Lets this server mail password resets, confirmations and invitations. · Learn more |
| Outgoing email › Mail server | 159 | Not configured: nobody can reset a password or get an invitation by email. |
| Download your data | 205 | The whole server as one archive, to restore into your own OpenTodo server. · Learn more |
| Download your data › Server archive | 100 | Keep it private: it holds every account’s sign-in data. |
| Audit log | 106 | Sign-ins, tokens, invitations, exports and setting changes. Never task content. · Learn more |
| Audit log › Record client addresses (IP) | 135 | Off by default; turning it off erases every stored address. |

#### Scenario: Notices over the limit
- **WHEN** a settings page shows one of the notices that were longer than one line (the demo note, the offline notes of the server-side cards, the shared offline note of Recent activity and the audit log, the weekly digest's email and encryption notes, the calendar feeds encryption note, the CalDAV encryption and plain-http notes, the plain-http webhook warning, the language-load failure, the two push notes, the two outgoing-email transport warnings, the assistant's encryption and kept-provider notes)
- **THEN** it reads as one line of at most 90 characters with the same meaning, and the warnings about unencrypted transport keep saying so on the line
