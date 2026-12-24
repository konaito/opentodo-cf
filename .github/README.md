# opentodo-cf

A fork of [OpenTodo](https://github.com/OpenTodoApp/OpenTodo) that runs in your own Cloudflare account, with no server and no container. It keeps OpenTodo's web app nearly unchanged and rewrites the server for Cloudflare Workers, D1, Durable Objects and R2.

- **You need** a Cloudflare account with a domain in it, [Bun](https://bun.sh) and Node.js. [Full list](#what-you-need)
- **It costs** what Cloudflare charges. We have not measured whether the free plan is enough. [Details](#cost)
- **One person installs one copy, in their own account.** It is not meant to be a service open to anyone

This fork is unofficial. It is not affiliated with, endorsed by or supported by the OpenTodo developers, Cloudflare or Void. Not every OpenTodo feature works here: read the [limits](#limits) first. OpenTodo itself is described in the [upstream README](../README.md).

日本語: [README.ja.md](README.ja.md)

## What it does

- Tasks, projects, notes and more, in the same web app as OpenTodo. Each device keeps a copy, so reading and writing work offline
- [Projects](../docs/projects.md) for work that ends and [Areas](../docs/areas.md) for work that goes on, such as accounting or sales, in two groups of the sidebar
- Sends your changes at once, and fetches changes from your other devices every 30 seconds
- File attachments: by default up to 10 MB each and 100 MB in total per person
- Projects and workspaces shared with people who can sign in to the same installation
- Export of your data as JSON
- Sign-in through Cloudflare Access. The Worker checks the sign-in and the email address again by itself
- [Keys for AI agents](#let-an-ai-agent-add-tasks) that may add tasks, mark them urgent and comment, and nothing else. Off until you set it up
- [Settings to connect](#connect-observation-and-yonabe) [observation](https://github.com/konaito/observation) and [Yonabe](https://github.com/konaito/yonabe). Both are optional

## What you need

| | |
| --- | --- |
| A Cloudflare account | It uses Workers, D1, Durable Objects and R2 |
| A domain in that account | For a hostname such as `todo.example.com`. Choose a name that has no DNS record yet |
| Cloudflare Zero Trust | The free plan covers up to 50 users |
| [Bun](https://bun.sh), Node.js 24 or later, and Git | Node.js builds the web app |

## How it fits together

```mermaid
flowchart LR
  B[Browser] --> A[Cloudflare Access<br>sign-in]
  A --> W[Worker<br>checks the sign-in again]
  W --> S[Web app files]
  W --> D[(D1<br>people, sharing)]
  W --> O[(Durable Objects<br>tasks and their changes)]
  W --> R[(R2<br>attachments)]
```

It is deployed with [Void](https://void.cloud). `worker/lib/settings.ts` turns `worker/opentodo.config.json` into the Worker's configuration. [CLOUDFLARE.md](../CLOUDFLARE.md) has the details.

## Install

**Nobody has yet followed these steps from start to finish in an empty account.** The deployment that runs today started from a D1 database and an R2 bucket created by hand. If a step fails, please open an issue.

Set up Cloudflare Access before the first deploy, so the sign-in is there before the address is. Replace `todo.example.com` with your own hostname. Do not open it in a browser until the deploy is done: your computer's DNS may remember that the name does not exist.

### 1. Get the code

```sh
git clone https://github.com/konaito/opentodo-cf.git
cd opentodo-cf
npm ci --prefix web
cd worker
bun install
```

Run every command below in `worker/`.

### 2. Put Cloudflare Access in front

Open **Zero Trust** in the [Cloudflare dashboard](https://dash.cloudflare.com/). The first time, choose a team name and a plan.

1. **Choose how to sign in.** Look at **Integrations** > **Identity providers**. To sign in with a code sent by email, add **One-time PIN**
2. **Create a service token for deploys.** Create it under **Access controls** > **Service credentials** > **Service Tokens** and keep the Client ID and the Client Secret. The secret is shown only once. `void deploy` uses this token to check that a new version answers
3. **Protect the whole hostname.** Under **Access controls** > **Applications**, create a self-hosted application for `todo.example.com` with an empty path. Give it two policies

   | Action | Include | Lets in |
   | --- | --- | --- |
   | **Allow** | **Emails**: your address | You |
   | **Service Auth** | **Service Token**: the token from step 2 | `void deploy` |

4. **Copy the AUD tag.** It is the **Application Audience (AUD) Tag** in the application's settings

### 3. Create the R2 bucket

Under **R2** in the dashboard, create a bucket named `opentodo-blobs`. Keep it private. If you choose another `name` in the next step, name the bucket `<name>-blobs`.

Void creates the D1 database during the first deploy.

### 4. Write your settings

Copy `opentodo.config.example.json` to `worker/opentodo.config.json`. The smallest version is:

```json
{
  "name": "opentodo",
  "accountId": "00000000000000000000000000000000",
  "domain": "todo.example.com",
  "access": {
    "teamDomain": "https://example.cloudflareaccess.com",
    "aud": "0000000000000000000000000000000000000000000000000000000000000000",
    "allowedEmails": ["you@example.com"]
  }
}
```

Then check it. The command stops and lists every value that is missing, wrong or still the example.

```sh
bun run check:config
```

This file holds no secrets, and Git ignores it. [Settings](#settings) explains each key.

### 5. Deploy

```sh
bunx void connect --platform cloudflare
export CF_ACCESS_CLIENT_ID='your Client ID'
export CF_ACCESS_CLIENT_SECRET='your Client Secret'
export CF_ACCESS_READINESS_ORIGIN=https://todo.example.com
bunx void deploy --platform cloudflare
```

This builds the web app, creates the D1 database and its tables, uploads the Worker and attaches the hostname.

**Keep a copy of `opentodo.config.json` and `void.lock.json`.** `void.lock.json` records the ID of the database that was created. Git ignores both, and you need them to update.

### 6. Check that the sign-in is in front

```sh
curl -i https://todo.example.com/
curl -i https://todo.example.com/api/v1/me
```

Both should answer 302 to your team's Access sign-in page. If not, check the hostname and the path of the Access application. Then open the address in a browser and sign in.

## Settings

| Key | | Meaning |
| --- | --- | --- |
| `name` | Required | The Worker's name. Changing it later creates another Worker |
| `accountId` | Required | Your Cloudflare account ID |
| `domain` | Required | The hostname you protected in step 2, without `https://` |
| `access.teamDomain` | Required | `https://<team name>.cloudflareaccess.com` |
| `access.aud` | Required | The AUD tag of the Access application |
| `access.allowedEmails` | Required | The email addresses that may use it. The Worker refuses anyone else, even if Access lets them through. Write `"everyone"` to leave the choice to the Access policy |
| `access.agentClientIds` | Optional | The Client IDs of the Access service tokens that [AI agents](#let-an-ai-agent-add-tasks) use. Without it, no agent gets in |
| `database` | Optional | The D1 database's name. The default is `<name>-db` |
| `databaseId` | Optional | The ID of an existing D1 database to use |
| `bucket` | Optional | The R2 bucket's name. The default is `<name>-blobs` |
| `connections.observationUrl` | Optional | The URL of your observation. The Worker gets it as `OBSERVATION_URL` |
| `connections.yonabeUrl` | Optional | The URL of your Yonabe. The Worker gets it as `YONABE_URL` |
| `limits.attachmentBytes` | Optional | The largest attachment, in bytes |
| `limits.attachmentQuotaBytes` | Optional | All attachments of one person, in bytes |
| `limits.opsPerUser` | Optional | The number of recorded changes one person can have. The default is 50,000 |
| `sourceUrl` | Optional | Where the app's "Source code" link leads. Set it to your own repository when you run modified code. The default is this repository |
| `killSwitch` | Optional | `true`, once deployed, refuses every write with 503. Sync stops too |

To keep the file somewhere else, put its path in the `OPENTODO_CONFIG` environment variable. After changing a setting, deploy again as in [Update](#update).

### Connect observation and Yonabe

These settings are for a screen that lists the work waiting for your decision. The screen is being built in [#4](https://github.com/konaito/opentodo-cf/issues/4).

- Without `connections.observationUrl`, the screen works with OpenTodo's tasks only
- With `connections.yonabeUrl`, links to that URL in a task's text become links that open the conversation
- Both must start with `https://` and have no path

Reading from observation also needs an Access service token. Store it as Worker secrets, not in the settings file:

```sh
bunx void secret put OBSERVATION_CLIENT_ID
bunx void secret put OBSERVATION_CLIENT_SECRET
```

Each command asks for the value. On a computer where you have not done step 5, run `bunx void connect --platform cloudflare` first.

On observation's side, add the Client ID to `access.apiClientIds`, and add the token to the **Service Auth** policy in Access.

**Everyone who can sign in to this OpenTodo can read the work waiting for approval in observation.** It is made for one person. Do not connect it if other people can sign in.

### Let an AI agent add tasks

An unattended agent can use OpenTodo without your sign-in. It can do six things: list tasks and read one, list projects and labels, add a task, mark a task urgent, and add a comment. It cannot edit, complete, restore or delete anything, not even the tasks it made. It sees what the person who made its key sees. Without the settings below, no agent gets in.

A request needs two things, and either one alone is refused:

- An Access service token, which gets it through Cloudflare Access
- A key of its own, which says which agent it is. Keys are made in the app, and the server stores only their hash

#### Set it up

1. In **Zero Trust** > **Access controls** > **Service credentials** > **Service Tokens**, create a token for agents. Do not use the token of `void deploy` or of observation: anyone holding it could then use an agent's key too
2. Add it to the application's **Service Auth** policy. Do not open a path in Access
3. Put its Client ID in `worker/opentodo.config.json`, then deploy as in [Update](#update)

   ```json
   "access": {
     "agentClientIds": ["<CLIENT_ID>"]
   }
   ```

4. In OpenTodo, open **Settings** > **AI** > **Agent accounts** and choose **New agent**. Then choose **New token** and copy the key. It is shown once

Make one agent for each program, so that you can tell them apart and stop one alone.

#### Use it

```sh
export CF_ACCESS_CLIENT_ID='the Client ID for agents'
export CF_ACCESS_CLIENT_SECRET='its Client Secret'
export OPENTODO_AGENT_KEY='otak_...'

agent() {
  curl -sS "https://todo.example.com/api/v1/agent/$1" \
    -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \
    -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \
    -H "X-OpenTodo-Agent-Key: $OPENTODO_AGENT_KEY" \
    -H "Content-Type: application/json" "${@:2}"
}

agent tasks
agent tasks -H "Idempotency-Key: backup-2026-12-23" -d '{"title":"Check the backup","priority":1}'
agent tasks/<TASK_ID>/urgent -X POST
agent tasks/<TASK_ID>/comments -d '{"body":"The disk is 91% full."}'
```

| Request | What it does |
| --- | --- |
| `GET tasks` | Open tasks, newest first. `?urgent=true`, `?project_id=`, `?area_id=`, `?limit=` (up to 100) and `?cursor=` |
| `GET tasks/<id>` | One task with its description and its newest 50 comments |
| `GET projects` | IDs, names and `kind`: `area` for a top-level project with the flow Area, else `project` |
| `GET labels` | IDs and names |
| `POST tasks` | Adds a task: `title`, and optionally `description`, `priority` (1 to 4), `due` (`{"date":"2026-12-31","time":"09:00","tz":"Asia/Tokyo"}`), `project_id`, `area_id` and `labels` (IDs) |
| `POST tasks/<id>/urgent` | Sets priority 1. There is no way back for the agent |
| `POST tasks/<id>/comments` | Adds a comment: `body` |

- A list looks at up to 200 tasks in one request. A page can be short or empty and still have a `next`: ask again with `?cursor=<next>` until `next` is `null`
- `area_id` of a task is the [area](../docs/areas.md) it is in, or `null`: the one its project is or is below, else the one it was given. A subtask is in the area of its parent. `project_id` is the stored value, which for a task that is only in an area is the area
- `?area_id=` lists every open task whose `area_id` it is, each once. With `?project_id=` too, a task must match both. An ID that is no area gives 400, and so does an area with more than 200 projects, archived ones included, below it: use `project_id`
- A project nested more than 64 levels deep is in no area here, though the app shows its area
- A new task with `area_id` alone is in the area only, and with `project_id` in both. An ID that is no area gives 400, and so does a `project_id` that is, or is below, another area
- Tasks of a project that is archived or in the Trash are listed too, as long as they are open. Such a project puts no task in an area, so a task that is only in an archived area has `area_id` `null`
- Send an `Idempotency-Key` when you add something. The same key and content return what was made the first time, so a retry adds nothing twice. The same key with other content is refused with 409
- The limits are 60 requests a minute and 200 writes a day for each agent, 64 KB for each request, 20 agents for each person and 5 keys for each agent. Past the first two, the answer is 429 with `Retry-After`
- What an agent writes also counts toward `limits.opsPerUser` of the person who made the key. A new task adds one change for each field it sets. When the account reaches 80% of that limit, agents are refused with 409 `limit_ops_total`, and the rest is kept for the person. Raise the limit and deploy to let agents write again. Changes in a shared project are not counted, for people or agents

#### Stop it

In the agent's panel, **Revoke** ends one key, **Disable** stops the agent until you reactivate it, and **Delete** removes it with its keys. Each counts from the next request. A key also ends by itself, after 90 days unless you choose otherwise. To stop every agent, empty `agentClientIds` and deploy.

The tasks and comments stay, with the agent's name.

#### Good to know

- An account with [end-to-end encryption](../docs/e2ee.md) cannot have agents. The server cannot read its tasks, and what an agent added would not be encrypted. Turning encryption on stops the agents that exist
- When an agent marks your task urgent, the task's version history names the agent. The activity list says only "AI assistant"
- Moving a task between a shared project and your own makes a copy, and the copy does not name the agent
- What an agent writes can come from anywhere. Treat it as you would mail from a stranger, also when another AI reads it

## Cost

From Cloudflare's pages for [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/), [R2](https://developers.cloudflare.com/r2/pricing/) and [Zero Trust](https://www.cloudflare.com/plans/zero-trust-services/), as of December 2026:

| | Free | Workers Paid |
| --- | --- | --- |
| Base price | $0 | From $5 a month |
| Worker requests | 100,000 a day | 10 million a month included |
| Worker CPU time | 10 ms for each request | 30 million ms a month included |
| Durable Objects requests | 100,000 a day | 1 million a month included |
| Durable Objects rows read and written | 5 million and 100,000 a day | 25 billion and 50 million a month included |
| D1 rows read and written | 5 million and 100,000 a day | 25 billion and 50 million a month included |
| R2 | 10 GB, 1 million Class A and 10 million Class B operations a month at $0 | The same |
| Zero Trust | $0 for up to 50 users | The same |

- Each open window syncs every 30 seconds: about 2,880 times if left open all day. This is calculated, not taken from a bill
- We have not measured whether the free plan is enough, in particular its 10 ms of CPU time for each request
- Durable Objects and D1 have no spending cap. On the paid plan, set a budget alert in the dashboard. It only notifies you; it does not stop usage
- The domain itself is separate

## Update

```sh
git pull
npm ci --prefix web
cd worker
bun install
export CF_ACCESS_CLIENT_ID='your Client ID'
export CF_ACCESS_CLIENT_SECRET='your Client Secret'
export CF_ACCESS_READINESS_ORIGIN=https://todo.example.com
bunx void deploy --platform cloudflare
```

To update from another computer, first copy `opentodo.config.json` and `void.lock.json` into its `worker/`.

To go back to the previous version, run `bunx void project rollback --platform cloudflare`. It does not bring back the contents of D1 or Durable Objects. We have not tried this with this app yet.

## Remove

`void project delete` does not delete anything in Cloudflare. First export the data you want to keep from the app's settings. Then delete these in the dashboard, in this order. We have not tried these steps yet either.

1. The Worker. The tasks in its Durable Objects go with it
2. The D1 database
3. The R2 bucket, after emptying it
4. In Zero Trust: the Access application, its policies, then the service token
5. The folder on your computer

The order matters: if you remove Access first, only the Worker's own check protects the address until the Worker is gone.

## Limits

- These parts of OpenTodo need a server this version does not have, so the app leaves them out. Their address opens the nearest page that is there. Each endpoint is listed in [worker/ENDPOINTS.md](../worker/ENDPOINTS.md)
  - Push notifications, notification channels, the notification list and the email digest. A reminder appears only while OpenTodo is open
  - Routines. Those already in your data stay there and in the export
  - The AI assistant, AI apps (MCP), connected apps, API tokens and a project's access for agents. [Agents](#let-an-ai-agent-add-tasks) work
  - Calendar sync, calendar feeds and CalDAV, webhooks, links to issues on GitHub and elsewhere, adding by email, and maps
  - Import, and the export as a ZIP of Markdown files. The JSON and CSV exports work, but there is no way to load them back
  - Public links, invitation links, and public pages for tasks and notes. Adding someone who already has an account by email works
  - Groups and activity of a workspace, activity older than what the device holds, who else is viewing a note, and forms
  - Password, passkeys, two-factor sign-in, linked accounts and OIDC. Cloudflare Access handles the sign-in
  - Turning on end-to-end encryption. An account that already has it keeps its settings as they were
  - The profile picture, and the pages for the server and its users
- By [Cloudflare's documentation](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/#log-out-as-a-user), both **Sign out** and **Sign out everywhere** end your sign-in on every device and in every app of the same Access account, 20 to 30 seconds later. Copies of your tasks on your other devices stay there
- If you lose a device, disable the person's account at the identity provider, then revoke the sign-in in **Zero Trust** > **Team & Resources** > **Users** with **Action** > **Revoke**
- OpenTodo's iPhone and Android apps do not support this version. On a phone, use the browser
- There is no tool to move data from the Go server
- There is no rate limit. Nothing stops heavy use by someone Access lets in
- Nothing is sent out automatically, nothing runs on a schedule, and there are no backups. Export your data if you need one
- Upstream changes are merged by hand, so this fork is behind OpenTodo

## Development

```sh
cd worker
bun run stage:web
bun run dev
bun run typecheck
bun run test
```

`bun run dev` needs neither a Cloudflare account nor a settings file. [CLOUDFLARE.md](../CLOUDFLARE.md) covers the architecture, the tests and how to merge upstream. Report problems with the Workers version in [this repository's issues](https://github.com/konaito/opentodo-cf/issues), not upstream.

## License

[AGPL-3.0](../LICENSE), the same as OpenTodo. The original work is copyright its authors and contributors. This fork mainly changes `worker/`, `.github/`, `CLOUDFLARE.md` and parts of `web/src`; the [Git history](https://github.com/konaito/opentodo-cf/commits/main) shows every change.

When you let other people use a modified version over a network, the AGPL-3.0 requires that they can get the source of the version that is running. If you change the code and run it for anyone besides yourself, publish your source and show those people where it is. Section 13 of the [LICENSE](../LICENSE) has the full terms.

The app's "Source code" link opens https://github.com/konaito/opentodo-cf. When you run a modified version, set `sourceUrl` in your settings to the address of your source, and the link follows.
