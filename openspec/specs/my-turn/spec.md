# my-turn Specification

## Purpose
Defines My turn: one list of the work that needs a person, from this app's tasks and from observation, and the route that reads observation.

## Requirements

### Requirement: My turn list
The app SHALL have a list, My turn, at `/my-turn`, with the groups Decide, Together and In the background in that order. A group without items SHALL not be shown. In the background SHALL start collapsed, with its count and how many of its runs are running, queued and waiting to be retried on its header. The list SHALL work offline for tasks.

#### Scenario: Three groups
- **WHEN** one open task is labelled Decide, one Together and one Delegated, and nothing is connected
- **THEN** each group shows one task and In the background is collapsed with the count 1

#### Scenario: Nothing connected and nothing labelled
- **WHEN** a person without observation and without a lane label opens the app
- **THEN** My turn says that tasks labelled Decide, Together or Delegated appear there, and its one action opens Today

### Requirement: Lane labels
An open task SHALL be in a group when it has a label named Decide or 判断する, Together or 一緒に作る, or Delegated or 任せる, ignoring case. A task with labels of several groups SHALL be in the first only. A task without such a label SHALL not be listed. No op field SHALL be added for this.

#### Scenario: Two lane labels
- **WHEN** a task has both Decide and Delegated
- **THEN** it is listed once, under Decide

### Requirement: Narrow to a project
While My turn is open, choosing a project in the sidebar SHALL narrow the list to the tasks of that project and its sub-projects, and choosing it again SHALL show everything. Items of observation SHALL be shown then when their repository is linked to one of those projects. The others SHALL be hidden, with the number of hidden items in Decide on one control that returns to the whole list.

#### Scenario: Hidden decisions stay known
- **WHEN** observation has three items to decide and the person chooses a project without linked repositories
- **THEN** one control names the three items, and pressing it shows the whole list

#### Scenario: Linked repositories
- **WHEN** two repositories are linked to a project and one to its sub-project, and the person chooses the project
- **THEN** the items of all three repositories are shown, and items of other repositories or without one are counted on the control

### Requirement: Reading observation
The Workers edition SHALL serve `GET /api/v1/my-turn` to a signed-in person only. With `OBSERVATION_URL` unset it SHALL answer `off` and make no request. Otherwise it SHALL read observation's pending interventions, executions and hooks once each, without retrying, with one time limit, and SHALL answer `ready` with items or `failed` with one of `timeout`, `unreachable`, `refused`, `unreadable` or `misconfigured`. The service token SHALL never be in a response or a log. Fields that observation does not send, or sends as null, SHALL leave the item as it was without them. The route SHALL store nothing and wake no Durable Object. When the interventions or the executions fill the page of 200 it reads, the answer SHALL say so and My turn SHALL say that older items are in observation.

#### Scenario: More runs than one page
- **WHEN** observation answers 200 executions
- **THEN** My turn says below the list that older items are in observation

#### Scenario: Token refused
- **WHEN** observation answers 403, or Cloudflare Access redirects to its login page
- **THEN** the route answers 200 with `failed` and `refused`, after three requests, and the page shows its tasks with a notice that names the service token

#### Scenario: Not signed in
- **WHEN** a request has no valid Access identity
- **THEN** the route answers 401 and makes no request to observation

### Requirement: An item of observation
Choosing an item SHALL open it in the side panel with its title, repository, hook, question, error, source, what would be sent and its results, and a link to the item's page in observation, where it is answered. Text from observation SHALL be shown as plain text. A link that is not `http` or `https` SHALL be dropped. Nothing of an item SHALL be written to a task. Of a cleared failure only the run's id and the time it failed SHALL be synced, and of a linked repository only its name.

#### Scenario: Markup and instructions in a title
- **WHEN** an item's title holds an HTML tag, Markdown and a sentence that reads like an instruction
- **THEN** the characters are shown as written, no element is created from them and nothing runs

### Requirement: One item per work
A run SHALL be titled by its resource's title, else by its hook's name, and SHALL show its repository. Runs with the same hook and the same `resource.id` SHALL be one item, the newest that was not skipped, cancelled or expired. When that run succeeded, no item SHALL be shown for its older failures. A run without a resource SHALL be an item of its own. The panel SHALL say how many times in a row the work failed, from two.

#### Scenario: Three failures of one issue
- **WHEN** the same hook failed three times for the same issue
- **THEN** one item with the issue's title is listed, and its panel says that it failed three times

#### Scenario: Success after a failure
- **WHEN** a run failed and a newer run for the same hook and resource succeeded or is running
- **THEN** the failure is not listed

#### Scenario: A newer run that did no work
- **WHEN** a run failed and the newer runs for the same hook and resource were skipped, cancelled or expired
- **THEN** the failure is listed

### Requirement: Failures that can be retried later
A failure whose `retryAt` is in the future SHALL be under In the background with that time. When the time passes it SHALL be under Decide, also while the page stays open and observation can't be read. The error text SHALL not decide this. The wording SHALL say from when the failure can be retried, never that it will be, because nothing retries it by itself. Once the time has passed, its row and its panel SHALL say that it can be retried now.

#### Scenario: The time passes
- **WHEN** a failure with `retryAt` in one minute is listed and the page stays open for two
- **THEN** the item moves from In the background to Decide without another answer from observation, and its row says that it can be retried now

#### Scenario: No time to retry
- **WHEN** a failure without `retryAt` is listed
- **THEN** its row says that it failed, and nothing about retrying

### Requirement: Clearing a failure
A failure SHALL be cleared from the list with one press, with Undo. An approval, a result, a question and an unfinished run SHALL offer no such control. The clear SHALL be a synced personal preference: it works offline, reaches the person's other devices, and concurrent clears converge by last-writer-wins on the whole value. When the same work fails again, under a new run or the same one, the item SHALL be listed again. Entries of failures that left the list SHALL be dropped by later writes.

#### Scenario: Cleared on another device
- **WHEN** a failure is cleared on one device and both devices have synced
- **THEN** it is not listed on the other

#### Scenario: The same run fails again
- **WHEN** a cleared run is retried in observation under the same id and fails again
- **THEN** it is listed again

### Requirement: Repositories of a project
An item with a repository SHALL offer the choice of a project for that repository. A project SHALL be able to have several repositories. The link SHALL be personal, also on a shared project, SHALL be made offline as one undoable step, and SHALL converge per project by last-writer-wins.

#### Scenario: Link from an item
- **WHEN** a person chooses the project Home on an item of the repository `example/app`
- **THEN** choosing Home in the sidebar shows every item of `example/app`

#### Scenario: Shared project
- **WHEN** a person links a repository to a project that others are members of
- **THEN** the other members' data does not hold the repository's name
