---
title: Agents in the Workers edition
summary: Let an unattended AI agent read your tasks, add one, mark one urgent and add a comment on Cloudflare Workers, and see which agent did it.
audience: admin
section: Integrations
specs: [agent-access]
screens: []
order: 42
---
# Agents in the Workers edition

On [Cloudflare Workers](https://github.com/konaito/opentodo-cf#let-an-ai-agent-add-tasks) an agent signs in with a key of its own, not with yours. It can read your tasks, add one, mark one urgent and add a comment. It sees which [area](areas.md) a task is in, and can add one to an area. It cannot edit, complete or delete, not even what it made.

## Make an agent

The person who runs the installation first sets `access.agentClientIds`: the [setup guide](https://github.com/konaito/opentodo-cf#let-an-ai-agent-add-tasks) has the steps and the requests. Until then Settings → AI → Agent accounts says what is missing.

Then open Settings → AI → Agent accounts, choose **New agent**, then **New token**, and copy the key. It is shown once. Make one agent for each program.

## See what it did

A task it added shows its name in the list, under the title on a phone, and in the task's details. A comment it added has its name and an Agent badge, and you can delete it but not edit it. When it marks your task urgent, Version history names it.

## Stop it

**Revoke** ends one key, **Disable** stops the agent until you reactivate it, and **Delete** removes it. Each counts from its next request. What it added stays, with its name.

Agents can fill 80% of the changes your account can store (`limits.opsPerUser`). Past that they are refused and the rest stays yours to write.

An account with end-to-end encryption has no agents, because the server cannot read its tasks.
