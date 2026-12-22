# my-turn Specification

## Purpose
Defines My turn: one list of the work that needs a person, from this app's tasks and from observation, and the route that reads observation.

## Requirements

### Requirement: My turn list
The app SHALL have a list, My turn, at `/my-turn`, with the groups Decide, Together and In the background in that order. A group without items SHALL not be shown. In the background SHALL start collapsed, with its count and how many of its runs are running and queued on its header. The list SHALL work offline for tasks.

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
While My turn is open, choosing a project in the sidebar SHALL narrow the list to the tasks of that project and its sub-projects, and choosing it again SHALL show everything. Items of observation carry no project, so they SHALL be hidden then, with the number of hidden items in Decide on one control that returns to the whole list.

#### Scenario: Hidden decisions stay known
- **WHEN** observation has three items to decide and the person chooses a project
- **THEN** one control names the three items without a project, and pressing it shows the whole list

### Requirement: Reading observation
The Workers edition SHALL serve `GET /api/v1/my-turn` to a signed-in person only. With `OBSERVATION_URL` unset it SHALL answer `off` and make no request. Otherwise it SHALL read observation's pending interventions, executions and hooks once each, without retrying, with one time limit, and SHALL answer `ready` with items or `failed` with one of `timeout`, `unreachable`, `refused`, `unreadable` or `misconfigured`. The service token SHALL never be in a response or a log. The route SHALL store nothing and wake no Durable Object. When the interventions or the executions fill the page of 200 it reads, the answer SHALL say so and My turn SHALL say that older items are in observation.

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
Choosing an item SHALL open it in the side panel with its title, question, error, source, what would be sent and its results, and a link to the item's page in observation, where it is answered. Text from observation SHALL be shown as plain text. A link that is not `http` or `https` SHALL be dropped. Nothing of an item SHALL be written to a task.

#### Scenario: Markup and instructions in a title
- **WHEN** an item's title holds an HTML tag, Markdown and a sentence that reads like an instruction
- **THEN** the characters are shown as written, no element is created from them and nothing runs
