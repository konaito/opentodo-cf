# agent-access Specification

## Purpose
Defines what an unattended agent may do in the Workers edition, how it signs in, and how what it made is shown.

## Requirements

### Requirement: What an agent may do
In the Workers edition an agent SHALL be able to list open tasks, read one task with its comments, list projects and labels, create a task, in an area too, set a task's priority to 1 and add a comment, at `/api/v1/agent/*`, and nothing else. It SHALL see only what the owner of its key can see, and write only where that person can. Any other path, method or field SHALL be refused, for its own tasks too, and every other API route SHALL refuse it.

#### Scenario: Adding an urgent task
- **WHEN** an agent creates a task with priority 1
- **THEN** the owner's open app shows it in Urgent after the next sync

#### Scenario: Completing
- **WHEN** an agent sends `completed_at` for a task it made
- **THEN** the request is refused and the task stays open

### Requirement: How an agent signs in
A request SHALL need a verified Access service token whose Client ID is in `access.agentClientIds`, and a key of an agent. With no Client ID set, every agent SHALL be refused and no agent or key can be made. The key SHALL be shown once, stored as a hash, never logged, and expire after 90 days unless the owner chose 1 to 365. Revoking a key, disabling or deleting its agent, and the owner losing access SHALL count from the next request.

#### Scenario: A stopped agent
- **WHEN** the owner disables an agent
- **THEN** its next request answers 401, and reactivating it lets the same key in again

#### Scenario: A key without the service token's permission
- **WHEN** a valid key comes with a service token that is not listed
- **THEN** the request is refused with 403

### Requirement: The agent's name
A task and a comment an agent made SHALL show its name, in a phone's list too, where it stands in the line under the title. The name SHALL be written by the agent routes only, refused from sync and REST on creation and on change, and stay after the agent is deleted. A person SHALL NOT be offered to edit an agent's comment. The task's version history SHALL name the agent that changed its priority.

#### Scenario: A forged name
- **WHEN** a device syncs a task with `agent_name`
- **THEN** that field is rejected and the rest is applied

### Requirement: Limits for an agent
An agent SHALL be refused with 429 and `Retry-After` past 60 requests a minute or 200 writes a day, also when requests arrive at the same time, and with 413 past 64 KB. It SHALL be refused with 409 when its write would take the owner's account past 80% of `limits.opsPerUser`; the rest is kept for the person, whose own limit does not change. A refused request SHALL write nothing. The rows a list reads SHALL NOT grow with the number of tasks, and SHALL stay bounded when it tells the area of each task: a page SHALL end early with a `next` rather than read past its bound or answer a wrong area.

#### Scenario: At the limit
- **WHEN** an agent sends its 61st request in a minute
- **THEN** it is refused and nothing is written

#### Scenario: The person's share
- **WHEN** an agent creates a task and the account has 80% of its changes stored
- **THEN** the agent gets 409 and nothing is written, and the person can still add a task

### Requirement: Repeated requests
A creation with an `Idempotency-Key` SHALL make one thing. The same key and content SHALL return it, other content SHALL be refused with 409, and what a person deleted SHALL NOT be made again. A key SHALL say nothing about another agent's.

#### Scenario: A retry
- **WHEN** the same creation arrives twice with one key
- **THEN** one task exists and both answers name it

### Requirement: Agents and encryption
An account with end-to-end encryption SHALL have no agents: making one and every request of an existing key SHALL be refused with 409.

#### Scenario: Encryption turned on later
- **WHEN** the owner turns encryption on
- **THEN** the agent's next request answers 409

### Requirement: Areas for an agent
The list of projects SHALL say of each whether it is an area. A task SHALL carry the `area_id` the app shows for it, and its `project_id` as stored. A list SHALL take `area_id` and return each open task of that area once over its pages, subtasks and tasks of projects included; with `project_id` too, only tasks that match both. A new task SHALL take `area_id`, alone or with `project_id`, and be stored as the app stores it, as ops that converge like any other. An `area_id` that names no area the owner can see, and one that differs from the area `project_id` is in, SHALL be refused with 400 and nothing written. A request without `area_id` SHALL be stored as before.

#### Scenario: The tasks of an area
- **WHEN** an agent lists with the `area_id` of an area that has a task of its own and a task of a project
- **THEN** it gets both, each once, whatever the page size

#### Scenario: Both places
- **WHEN** an agent creates a task with a project and an area
- **THEN** the owner's app shows it in both after the next sync

#### Scenario: Not an area
- **WHEN** an agent sends an `area_id` that names a project, an archived area or nothing
- **THEN** the request is refused with 400 and nothing is written

#### Scenario: Another area
- **WHEN** an agent creates a task with a `project_id` below one area and the `area_id` of another
- **THEN** the request is refused with 400 and nothing is written

#### Scenario: An archived project
- **WHEN** an open task's project is archived or in the Trash
- **THEN** the task is listed as before, and that project puts it in no area

#### Scenario: Nested too deep
- **WHEN** a project is more than 64 levels deep below an area
- **THEN** the agent reads it and its tasks as in no area

#### Scenario: Without a key
- **WHEN** a request with `area_id` comes without an agent's key
- **THEN** it answers 401

#### Scenario: A retry across an update
- **WHEN** a creation without `area_id` is sent again with its `Idempotency-Key` after the server was updated
- **THEN** it returns the first task
