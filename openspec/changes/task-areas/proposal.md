## Why

A task often belongs to a project and to ongoing work at the same time: "Send the estimate" is part of one project and of Sales. A task has one `project_id`, so today it is in one of the two and missing from the other. See [konaito/opentodo-cf#1](https://github.com/konaito/opentodo-cf/issues/1).

## What changes

- A task can be in a project and in an area. It stays one task: a change made from either side is the same change.
- The task's details have an **Area** row above **Project**.
- An area's page lists its own tasks and those of projects that are also in it, which name their project. A project's page names each task's area.
- The counts beside an area include both kinds, each task once.
- A copy, a move to a shared project, a subtask made a task of its own and the next occurrences and records of a repeating task keep the area.
- Changing a project's flow asks first when tasks would no longer show their area.

## Scope

- In: the op field `task.area_id`, the web app at every width, the records the Go server writes, the docs.
- Out: quick add, filters, grouping, bulk edits and the history's words (the next change); the agent routes of the Workers edition and the Go server's REST and agent tools; sharing an area; assigning an agent. No item of ROADMAP.md. No new environment variable; the op log format gains one optional field.
