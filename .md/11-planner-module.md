# Academic Planner Module

## Purpose

Provide students with personal academic task and deadline management.

## Core Features

- Create task
- Update task
- Delete task
- Mark complete
- Set due date
- Set priority
- Filter tasks
- Calendar representation

## Task Lifecycle

```text
TODO
 -> IN_PROGRESS
 -> COMPLETED
```

A user can only access their own planner tasks.

## Endpoints

```text
GET    /planner/tasks
POST   /planner/tasks
GET    /planner/tasks/:id
PATCH  /planner/tasks/:id
DELETE /planner/tasks/:id
```

## Task Data

- title
- description
- dueDate
- priority
- status
- userId

## Notifications

Future deadline reminders can create Notification records.

A scheduled background job can later process upcoming deadlines, but this should remain separate from the basic CRUD implementation.
