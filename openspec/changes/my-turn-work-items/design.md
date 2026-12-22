## D1. Which run stands for the work

Runs are grouped by hook id and `resource.id`. A run without a resource stands alone, as before. The newest run stands for the group, by when it started, or by its last change while it has not started: observation retries a run under the same id, so the order of creation is not enough.

A run that was skipped, cancelled or expired did no work, so it never hides an older failure. `failures` counts the failures since the last run that went on or succeeded; the panel shows it from two.

## D2. When a failure can be retried

The route passes `retryAt` on and the client places the item, because the page can stay open past that time while observation is unreachable. Only a valid `retryAt` counts. The error text is never read to guess a limit.

## D3. What was cleared belongs to the person

`user_prefs.my_turn_cleared` is one JSON object from the run's opaque id to the time it failed, like `calendars_hidden`. An item is cleared while it did not fail after that time, so a retry under the same id brings it back, and a new run has a new id. No title, repository or error is written.

Every write drops the entries that failed more than eight days ago and are not in the list: observation's failures leave the list after seven. The value therefore never holds more than the failures of about a week.

It is written through `mutate`, so it works offline and converges by last-writer-wins on the whole value. If two devices clear different items while both are offline, the later one wins and the other item shows again; clearing it once more is the whole cost. Rejected: an entity per cleared item, whose tombstones would stay in the op log, and marking it in observation, whose service token may only read.

The failure time is `runFinishedAt`, else `finishedAt`, else `updatedAt`: observation moves `updatedAt` when it checks a run that already failed.

## D4. A repository belongs to a project for one person

`project_prefs.repos` lists `owner/name` strings. The row is personal, so the members of a shared project do not learn the names of someone's private repositories; a field on `project` would tell them. A project can have several repositories. Choosing a project on an item moves its repository there from any other project, in one undoable step.

The link is made from the item, where the repository is known and nobody types its name. Rejected: a field in the project's dialog, which needs the name typed and has no effect until an item of that repository exists; and reading links in the project's note, which would link a repository someone only mentions.

An approval, result or question takes its repository from the run it belongs to, when that run is among the ones read.

## Impact

- Data model: two additive fields. An older client keeps them unread.
- Privacy: the Workers edition's server already reads these names from observation, so they are not end-to-end encrypted content.
- Cost: still three requests to observation per read, and no Durable Object is woken by the route. A clear or a link is one ordinary sync write.
- Interface budget: no new chrome above the list. One control at the end of a failure's row, shown on hover as in the Trash.
- No dependency.
