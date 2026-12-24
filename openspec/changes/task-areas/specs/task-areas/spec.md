## ADDED Requirements

### Requirement: A task in a project and an area
A task SHALL be able to belong to one project and one area at once, as one task. The area SHALL be `project_id` for a task that is only in an area and `area_id` for a task that is also in a project. `area_id` SHALL NOT be read while `project_id` names an area or a project below one, and an `area_id` that names no live area SHALL read as no area and be kept. A subtask SHALL follow its parent, completed or not, and SHALL be read on its own while its parent is in the Trash. The choice SHALL work offline and converge per field, the newest write winning.

#### Scenario: One task, two places
- **WHEN** a task of a project is given an area
- **THEN** the project and the area both list it, and completing it in one completes it in the other

#### Scenario: No area keeps the project
- **WHEN** a person chooses None as the area of a task in both
- **THEN** the task stays in its project

#### Scenario: A project for a task only in an area
- **WHEN** a task that is only in an area is given a project
- **THEN** it is in both, written in one batch

#### Scenario: The area is not there
- **WHEN** `area_id` names a deleted, archived or unknown project, or one that is no area
- **THEN** the task reads as having no area, and the stored value is unchanged

#### Scenario: Offline on two devices
- **WHEN** two offline devices choose different areas for one task and then sync
- **THEN** both show the area chosen last

### Requirement: Choosing the area
A task's details SHALL show Area above Project at every width, with one choice and None. A subtask's area SHALL be shown and not be choosable there. The choices of Project SHALL NOT list areas, and choosing no project SHALL leave the task in its area.

#### Scenario: On a phone
- **WHEN** a person opens a task at 390 px and chooses an area
- **THEN** the task is listed in that area

### Requirement: An area's list and count
An area's page SHALL list its own tasks and the tasks of projects that are in it, and SHALL name the project of the latter. A project's page SHALL name the area of each task that has one. The count beside an area SHALL include both kinds, each once.

#### Scenario: Counted once
- **WHEN** an area holds one task of its own and one task of a project
- **THEN** the count beside it is 2

### Requirement: The area stays with the task
Duplicating a task, moving it across sharing scopes, making a subtask a task of its own, completing or skipping an occurrence and splitting a series SHALL keep the area.

#### Scenario: A repeating task
- **WHEN** a repeating task in a project and an area is completed
- **THEN** the record and the next occurrence are in both

### Requirement: Deleting and restoring an area
Deleting an area SHALL move it and the tasks that are only in it to the Trash, and restoring it SHALL bring them back. A task that is also in a project SHALL stay in the project, and SHALL be in the area again after it is restored.

#### Scenario: Delete and restore
- **WHEN** an area with one task of its own and one task of a project is deleted and then restored
- **THEN** the first goes to the Trash and comes back, and the second is in its project throughout

### Requirement: Changing the flow
When changing a project's flow would stop tasks from showing their area, the app SHALL say how many, counting a subtask with its parent, and ask before it changes the flow. It SHALL NOT rewrite `area_id`.

#### Scenario: Back again
- **WHEN** an area becomes a project and later an area again
- **THEN** the tasks that were in it through `area_id` are in it again
