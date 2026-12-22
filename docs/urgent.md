---
title: Urgent
summary: Every open task with priority 1 in one list, across projects and with or without a date, and its red number in the sidebar.
audience: user
section: Guides
specs: [urgent]
screens: [urgent#what-is-in-urgent]
order: 22
---
# Urgent

<picture><source srcset="images/urgent-dark.webp" media="(prefers-color-scheme: dark)"><img src="images/urgent-light.webp" alt="Urgent with tasks of three projects, some with a date and some without, and a red 6 next to Urgent in the sidebar."></picture>

Urgent is in the sidebar between Upcoming and Anytime. Press <kbd>g</kbd> <kbd>Shift+U</kbd> to open it.

## What is in Urgent

Urgent lists every open task with [priority 1](priorities.md) in the workspace, grouped by project: with a date or without, late, parked in Someday, a subtask, or assigned to someone else. A task due today is in both Today and Urgent. Tasks of archived projects and of the Trash are left out.

[Quick add](quick-add.md) here adds a task with priority 1. A task leaves the list when you complete it or change its priority, on any device.

The red number in the sidebar is how many there are. With none there is no number.

## On a phone

Urgent is in the menu. To make it a tab, move it among the first three in [Sidebar destinations](sidebar-counts-and-order.md#order-the-main-destinations).

## From an AI agent or a script

Give the task priority 1: [through MCP](mcp.md), or with the [API](api.md):

```
PATCH /api/v1/tasks/<id>
{"priority": 1}
```

`POST /api/v1/tasks` takes `priority` too, and priority 4 takes the task off the list. The Workers edition has the API only, and accepts it from a person's Cloudflare Access identity, not from a service token.
