# Areas

Work that ends is under Projects, and work that goes on is under Areas.

## Sub-features

- `areas-groups` lists top-level projects with the flow Area in `[data-testid=sidebar-areas]`, under Projects.
- `areas-add` makes one from the heading's button, also under Simple lists.
- `areas-order` moves an area among the areas only.
- `areas-kind` moves a project to the other group when its flow changes.
- `areas-trash` deletes and restores an area with its tasks.
- `areas-phone` shows both in the Projects tab and the drawer.
- `areas-task` puts one task in a project and an area; both list it and name the other.

## How to get to it (user POV)

- Press + beside Areas in the sidebar. On a phone, open Projects and press New area.
- Open a task and choose Area: from Add at 1280 px, from its row on a phone.

## Driving it with verify.sh

- `verify.sh local areas` runs `A1` to `A9-drawer`. `scripts/js/areas.js` reads the page and `GET /api/v1/projects`.
- `verify.sh local task-areas` runs `T1280-1` to `T390-8-area`. `scripts/js/task-areas.js` makes the data, reads the page and replays `POST /api/v1/sync` for `project_id` and `area_id`.
- Dropping a task on an area, a subtask's area and the question before a flow change are checked by `web/src/app/areaList.test.tsx`, `web/src/app/task-detail/taskArea.test.tsx` and `web/src/app/menus/flowAreaQuestion.test.tsx`.
- Dragging, Sort by name, the find field, sub-projects and shared projects are checked by `web/src/lib/areas.test.ts` and `web/src/app/sidebarAreas.test.tsx`, not in the browser.

## Gotchas

- `data-sidebar-group` holds the heading in the language of the browser. The journey uses `data-testid`.
- Simple lists is the default, and its menu has Flow only on a project whose flow is set. The journey turns an area into a project from the menu, and back over the API.
