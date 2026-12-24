## D1. One field on the task

`task.area_id` is a string or null, declared in `internal/sync/ops.go`. An older client keeps a field it does not know, where it would drop a row of a kind it does not know. An older Worker answers `unknown_field`, and the client holds the change and sends it again later. Rejected: a new kind of row, a label with a mark, and a personal row per task, which would need a join in every list and count.

## D2. Reading the pair

| The task is | `project_id` | `area_id` |
|---|---|---|
| nowhere | null | null |
| only in an area | the area | null |
| only in a project | the project | null |
| in both | the project | the area |

- While `project_id` is an area or a project below one, `area_id` is not read.
- `area_id` that names nothing, a deleted or archived project, or a project that is no area reads as no area. The value is kept, so restoring the area or its flow brings the task back.
- Two devices can leave `project_id` null with `area_id` set. The task is then in that area and, being without a project, in the Inbox too, so it is never lost.
- A subtask is in its parent's area. Its own `area_id` is not read while the parent is there, and is written when it becomes a task of its own.

`web/src/lib/taskArea.ts` holds these rules, and `web/src/lib/taskArea.vectors.json` the cases every implementation reads.

## D3. Writing the pair

Both fields are written in one batch. Choosing no project leaves the task in its area, choosing no area leaves it in its project, and a task that is only in an area keeps the area when it gets a project. A move to an area or below one ends the other link. A move to the Inbox ends both.

## D4. Deleting an area

One write on the area's row, as for a project. The tasks whose `project_id` is the area go with it to the Trash and come back with it. A task of a project stays there, and its `area_id` is not touched, so restoring the area shows it there again.

## D5. Showing the other place

The name of the other place uses the slot of the project's name on a row, so rows get no new part. A row of an area names the project, and a row of a project names the area. Subtask rows name nothing, as they follow the row above.

## D6. Choosing a place

Project's choices leave areas out, so a task is put in an area in one place only. Projects below an area stay in them. Dropping a task of a project on an area writes `area_id` and leaves the project; any other task moves there.

## D7. The question before a flow change

The count compares the areas before and after the change, so it covers an area that becomes a project and a project with linked tasks that becomes an area. With a count of zero the flow changes at once.

## Impact

- Data: one additive op field; no migration. Each choice writes one or two fields.
- Sync: last write wins per field, as for every field.
- Encryption: an id, not content, like `project_id`.
