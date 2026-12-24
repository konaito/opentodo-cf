## D1. One reading of the area

`worker/src/agents/taskArea.ts` holds the rules, and the Worker's tests run the app's cases (`web/src/lib/taskArea.vectors.json`) against it. `area_id` in an answer is what the app shows, so a subtask has its parent's. `project_id` stays the stored value. Rejected: answering the stored `area_id`, which is null for a task that is only in an area.

## D2. Finding the tasks of an area

One walk per scope (the person's own, then each shared project): the tasks whose `project_id` is the area or a project below it, then the top-level tasks whose `area_id` is the area, each with its subtasks. A subtask that has a nearer place of its own is left to that place, so every task is found once. The cursor holds the walk's path of ids and rows. All are index lookups. Rejected: looking at every open task and keeping those of the area, which reads more with every task.

## D3. What a request reads

- At most 200 tasks looked at, subtasks and completed parents included.
- At most 200 parents and 200 projects looked up to tell the area. A page that would need more ends early with a `next`; an area is never guessed.
- A project nested more than 64 levels deep reads as in no area, as the Go server stops there too (`internal/sync/partition.go`). The app has no such bound, so it still shows the area. Rejected: climbing without a bound, where one deep chain reads past every other limit.
- At most 200 projects, archived ones included, below one project of the area. Past that `area_id` answers 400 and `project_id` still works.

## D4. Refusing instead of dropping

`area_id` that names no area, and a `project_id` in another area, answer 400: the app would not read that `area_id`, so storing it would lose it silently. `project_id` with `area_id` in a list means both.

## Impact

- Data: none. A new task sets one field more only when it is in both.
- Retries: the digest of a request without `area_id` is unchanged, so a retry sent across an update is still recognised.
- Memory and image size: no dependency.
