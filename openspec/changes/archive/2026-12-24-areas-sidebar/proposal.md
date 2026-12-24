## Why

Work that ends and work that goes on are mixed in one list of projects. A company runs a few projects at a time beside work that never finishes, such as accounting, contracts and sales, and has no place that shows the second kind. See [konaito/opentodo-cf#1](https://github.com/konaito/opentodo-cf/issues/1).

## What changes

- The sidebar and the phone's Projects tab have two sections: **Projects**, then **Areas**. An area is a top-level project with the flow Area, which exists already.
- Each section has its own heading, add button, fold and order.
- The Favourites group leaves the sidebar, and with it Pin to sidebar in the project, label and view menus and commands. The stored pins stay.
- Two fixes in Settings: the notice under App icon badge keeps its distance from the card's edge, and where signing out also ends the other devices, the row says Sign out instead of Sign out here.

## Scope

- In: every edition of the web app, its phone screens, the docs. The group is replaced everywhere, not only on Workers: the issue asks for Areas in its place, and a switch per edition would need a new part in the server's list for a difference nobody asked for.
- Out: a task's own link to an area (`area_id`), quick add, filters, bulk edits, what agents can read, the server, the native sidebar of the phone apps, and the pins themselves: the API, routines, notes and older clients read and write them as before. No item of ROADMAP.md.
