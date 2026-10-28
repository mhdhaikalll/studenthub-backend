# Admin Module

## Purpose

GET all the relevant data from the system including system's health, user's data and metadata of the system.

## Responsibilities

- Get system's health
- Get all registered user
- Update user's role
- Approve user profile
- Get all resources, workspace, mentoring and discussion
- Monitor resources, workspace, mentoring and discussion

## Data

Admin manages:

- Users
- Discussions
- Comments
- Mentoring
- Workspaces

## Endpoints

GET   /admin/system-health
GET   /admin/users
PATCH /admin/users/:userId
GET   /admin/discussions
PATCH /admin/discussions/:discussionId
GET   /admin/discussions/:discussionId/comments
PATCH /admin/discussions/:discussionId/comments/:commentId
GET   /admin/mentors
PATCH /admin/mentors
GET   /admin/mentoring/reports
PATCH /admin/mentoring/reports/:id
GET   /admin/workspaces
PATCH /admin/workspaces

## Rules

Only one admin, which is superadmin. Superadmin can view every endpoint but cannot view sensitive data such as user's password and all workspace's messages.

Mentoring misconduct reports are moderated through `/admin/mentoring`. Resolving a
report as `ACTIONED` deactivates the reported mentor profile, which removes them
from discovery and prevents new requests while keeping their history intact. The
full report and moderation rules are in `09-mentoring-module.md`. 
