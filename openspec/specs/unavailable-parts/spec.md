# unavailable-parts Specification

## Purpose
Defines how the app leaves out what the Workers edition's server does not have, and how the app installs behind Cloudflare Access.

## Requirements

### Requirement: The server names what it lacks
The Workers edition SHALL send the names of the parts it lacks as `unavailable` in `auth/status`. The app SHALL leave out every entry, page, button and request of those parts, also in the command palette, settings search and keyboard shortcuts. Without the field the app SHALL show everything. It SHALL use the last names it received until the server answers.

#### Scenario: Opening settings in the Workers edition
- **WHEN** a person opens every screen and settings page
- **THEN** no request is answered with 404 or 302

#### Scenario: The Go server
- **WHEN** `auth/status` has no `unavailable` and none was received before
- **THEN** every part is shown

#### Scenario: Starting offline
- **WHEN** the app starts without a connection after an earlier visit
- **THEN** the same parts are left out

### Requirement: The address of a missing part
The address of a part the server lacks SHALL open the nearest page that is there. A settings section with one page left SHALL open that page directly.

#### Scenario: A bookmark
- **WHEN** a person opens the address of the assistant's settings
- **THEN** a settings page that works opens

### Requirement: Nothing is accepted and dropped
The Workers edition SHALL NOT answer success to a write it does not keep. Data of a missing part SHALL stay in the account and the export.

#### Scenario: Routines
- **WHEN** an account with routines is exported
- **THEN** the routines are in the file

### Requirement: The list follows the code
A test SHALL fail when the app calls an endpoint the Worker lacks and no name covers it, when a name covers an endpoint the Worker has, and when the app never asks about a name.

#### Scenario: Merging upstream
- **WHEN** upstream adds a call to an endpoint the Worker lacks
- **THEN** `bun run endpoints` names it and exits with 1

### Requirement: Installing behind Access
The app SHALL request its manifest with the sign-in cookie. The manifest SHALL stay behind Access.

#### Scenario: Signed in
- **WHEN** a signed-in person opens the app in Chrome
- **THEN** the browser reads the manifest and finds nothing against installing
