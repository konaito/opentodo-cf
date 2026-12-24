## D1. An area is a project with the Area flow

`web/src/lib/areas.ts` has the one test: shown at the top level, and flow `area`. "Top level" is that of the tree on screen, so an area whose parent is archived is an area too. `sideOf` walks up to the top project, so a tree is never split. Rejected: a new kind of row. It would repeat names, colours, icons, order, the Trash, sections and notes, and a client that does not know a kind drops its rows.

## D2. Two groups, projects first

The existing Projects group takes a side and is drawn twice. The maintainer chose Projects above Areas from the drawn alternatives. Areas is always there, also empty, because Simple lists hides the flow menu and the heading's button is then the way to make one.

## D3. An order per side

Positions stay one field. A move, a step and Sort by name plan their change among the top-level projects of one side only, so nothing is written for the other. A drop beside a project of the other side is refused. Changing the flow keeps the position, so a project that comes back finds its place.

## D4. Making and changing

New area writes the name, colour and `flow_mode` in one batch, with no parent to choose. The flow menu and Set project flow change the kind afterwards. The line for an empty group names examples and creates none. An area's menu says Delete area; deleting and restoring are those of a project.

## D5. Favourites leave the screen, not the data

Everything pinned is still listed in its own group, and the built-in views are on the Views page. A pin item with no group would do nothing a person can see, so the menus and the palette lose it. The pinned notes keep theirs. `lib/favourites.ts` is unchanged, and new views still set their pinned flag for older clients.

## D6. The phone

Projects stay cards. Areas are rows, since they have no bar and no next step to show, and six fit on one screen. With more than three projects the first heading offers the number of areas and scrolls there. The tab bar is unchanged.

## Impact

- Data: none. No op field, no migration, no server change. The sides are derived on the device, so they hold offline and converge as `flow_mode` does.
- Interface budget: one more sidebar group in place of another. No destination, tab or shortcut.
- Size: the first load is 1.2 KB gzip smaller than before.
- No dependency, no outbound request.
- Origin of the design: the maintainer chose from drawn screens attached to the issue's work, not from proposal stories.
