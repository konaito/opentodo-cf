## Why

A task can be in an area, but an unattended agent cannot tell which projects are areas, list the tasks of one, or add a task to one. See [konaito/opentodo-cf#1](https://github.com/konaito/opentodo-cf/issues/1).

## What changes

- The list of projects says `kind`: `area` or `project`.
- A task has `area_id`, read by the rules of the change `task-areas`.
- `GET tasks?area_id=` lists the tasks of an area, and `POST tasks` takes `area_id`.

## Scope

- In: `/api/v1/agent/*` of the Workers edition and its docs. Additive: a request without `area_id` is answered and stored as before.
- Out: the app, the Go server's REST and agent tools, the routes people use, the limits, and editing by an agent. No item of ROADMAP.md. No new op field and no new environment variable.
