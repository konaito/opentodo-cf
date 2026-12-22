---
title: My turn
summary: One list of the work that needs you, from your labelled tasks and from observation, how to narrow it to a project, how to clear a failure, and how to connect observation on the Workers edition.
audience: user
section: Guides
specs: [my-turn]
screens: [my-turn]
order: 20
---
# My turn

<picture><source srcset="images/my-turn-dark.webp" media="(prefers-color-scheme: dark)"><img src="images/my-turn-light.webp" alt="My turn with the groups Decide, Together and In the background; a question from observation is open in the panel, with Answer in observation and Open conversation at the bottom."></picture>

My turn is the first item in the sidebar and the screen the app opens on, until you [choose another start view](saved-views.md). On a phone it is the first tab. It lists the work that needs a person, in three groups:

| Group | Holds |
| --- | --- |
| **Decide** | Tasks you decide on, and the approvals, results, questions and recent failures in observation |
| **Together** | Tasks you work out in a conversation |
| **In the background** | Tasks you handed over, and the runs observation has not finished. Closed until you open it |

## Put a task in a group

Give the task one of these [labels](manage-labels.md). Capital letters don't matter:

| Group | Label |
| --- | --- |
| **Decide** | `Decide` or `判断する` |
| **Together** | `Together` or `一緒に作る` |
| **In the background** | `Delegated` or `任せる` |

A task with two of these labels shows once, in the first group of the table. A task with none of them isn't on this screen. If you rename the label, its tasks leave the screen, because the name is what puts them there.

## Narrow it to a project

While My turn is open, choose a project in the sidebar to see only its tasks and those of its sub-projects. Choose it again, or press its name in the header, to see everything. **Open project** in the header's menu opens the project itself.

Items from observation are shown too when their repository is linked to one of those projects. To link one, open an item and choose the project under **Project for owner/name**. A project can have several repositories, and a repository belongs to one project. The link is yours alone, also on a shared project. The button under the list says how many items you have to decide on elsewhere, and shows everything again.

## Answer an item

Choose an item from observation to see what is asked, where it came from and what would be sent. **Answer in observation** opens it there, where you answer it. **Open conversation** opens the conversation of its run, when there is one. Nothing is copied into your tasks.

An item from a run has the title of the issue or message that started it, and its repository. When the same hook runs again for the same issue, only the newest run is listed; the item's panel says how many times in a row it failed. If a newer run is going or succeeded, the failure is gone. An older version of observation sends no issue: the title is then the hook's name and every run is listed.

## Failures

When observation knows when a failed run can be retried, for example after a usage limit, the failure waits under **In the background** with that time. When the time has passed it moves to **Decide**.

**Clear from the list**, the cross at the end of a failure or the button in its panel, takes it off the list on all your devices. **Undo** brings it back. It is listed again when the same work fails again. Approvals, results and questions can't be cleared: they stay until you answer them in observation.

## Limits

The screen reads at most 200 open items and the 200 newest runs. **Older items are in observation.** under the list means there are more than that.

## Connect observation

The Workers edition reads observation through a Cloudflare Access service token. Set these on the Worker:

| Variable | Value |
| --- | --- |
| `OBSERVATION_URL` | The address of observation, with `https` |
| `OBSERVATION_CLIENT_ID` | The service token's client id |
| `OBSERVATION_CLIENT_SECRET` | The service token's client secret, as a secret |
| `YONABE_URL` | Optional: the address **Conversations** opens |

Without `OBSERVATION_URL` the screen shows your tasks only. The token stays on the server. Everyone who can sign in to this app can read what waits in observation, so connect it only where you are the only person who can.

When observation can't be read, the screen keeps your tasks and says why: it took too long, it can't be reached, it refused the token, its answer can't be read, or a setting is missing. It asks again every two minutes while the screen is open, and when you press **Retry**.
