## Why

Someone who runs many projects at once, with agents working on most of them, needs one place that shows what waits for them. Today that work is spread over tasks in this app and approvals, questions and results in observation, which has its own screen. Opening every project to find the few things that need a decision is the cost this change removes. See [konaito/opentodo-cf#4](https://github.com/konaito/opentodo-cf/issues/4).

## What changes

- A new list, **My turn**, first among the primary destinations and the default start view. It has three groups: **Decide**, **Together** and **In the background**.
- Tasks join a group through an ordinary label with a fixed name. The op schema does not change.
- The Workers edition reads observation's open interventions and unfinished runs through one authenticated route, `GET /api/v1/my-turn`, configured with optional variables. An item opens in the side panel and is answered in observation.
- While My turn is open, a project in the sidebar narrows the list to that project.

## Scope

- In: the list, the detail panel, the route of the Workers edition, the docs.
- Out: answering an item inside this app (observation accepts answers from a signed-in person only), matching observation's items to projects, Areas (#1) and Urgent (#2). The Go server has no such route; there the list shows tasks only.
