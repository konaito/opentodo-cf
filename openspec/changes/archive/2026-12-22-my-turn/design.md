## D1. A route with an optional project

`/my-turn` is the whole list and `/my-turn/<project>` one project's part of it, so back, a reload and a shared link keep the filter. The sidebar's project rows set it while My turn is open; pressing the chosen project again clears it. Rejected: a second project picker in the page, because the sidebar already lists the projects.

## D2. Seventh destination, first screen

My turn is the seventh primary destination and `MAX_PRIMARY_DESTINATIONS` rises from six to seven. The other six stay: each is used on its own, and moving one to More would change every existing sidebar for a screen some people will not connect. A device that never chose a start view opens on My turn; a stored choice wins. The Inbox lives at `/`, where a launch opens the start view, so the history entry of an Inbox the person went to inside the app is marked and a reload of it stays.

The phone bar keeps four tabs. My turn takes the first and the Inbox moves to the drawer. A stored destination order decides the three lists instead, first three first, so an order from before this change keeps its tabs. The native apps' bar stays as it is: their contract has no such tab. When nothing is connected and no task has a lane label, the page says how a task gets there and its one action opens Today.

## D3. Lanes are labels

A task is in a lane when it has a label named Decide, Together or Delegated, or 判断する, 一緒に作る or 任せる, ignoring case. The first of that order wins, so a task shows once. A task without such a label is not listed. Rejected: a new task field, which would change the op schema on every client. The cost is that renaming the label takes its tasks out of the list; the guide says so.

## D4. Observation stays the source

The route builds each item field by field and returns no headers and no upstream error body. Nothing is stored: not in D1, not in a Durable Object, not in the op log. The client keeps the last answer in memory. Outside text is rendered as text, never as Markdown or HTML, and only `http` and `https` links pass.

Failures come back as a 200 with a reason (`timeout`, `unreachable`, `refused`, `unreadable`, `misconfigured`), so the page keeps its tasks and names the cause. A redirect is `refused`: Cloudflare Access answers a bad service token that way, and following it would send the token to another host.

## D5. Cost

One read of the page is three requests to observation, in parallel, with one 8 second limit and no retry. The client asks while the page is visible, every two minutes, and never faster after a failure; Retry is a person's press. The route needs only the D1 row that authenticates the request and wakes no Durable Object.

## Impact

- Security: whoever can sign in to this app can read observation's open items through the service token. The Workers edition is meant for one person behind Cloudflare Access; `docs/my-turn.md` says so.
- No dependency. No telemetry. Outbound requests go only to the configured `OBSERVATION_URL`.
- Interface budget: primary destinations 6 to 7. No new shortcut.
