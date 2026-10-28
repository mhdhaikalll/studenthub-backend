# # Student Community Web Application for Academic Resource Sharing and Peer Collaboration - Agent Context

Focus on these documents before making architectural changes:

1. `01-introduction.md` - project context, objectives, target users and core principles.
2. `02-business-goal.md` - primary goal, business problem, business objective, scope boundary and success criteria.
3. `03-system-design.md` - architecture, technology used, rules, database design.

Focus on these documents before making module-level and workflow changes:

1. `04-authentication-module.md` - authentication structure and flow
2. `05-user-module.md` - user structure and flow
3. `06-admin-module.md` - admin structure and flow
4. `07-discussion-module.md` - discussion structure and flow
5. `08-resource-module.md` - resource structure and flow
6. `09-mentoring-module.md` - mentoring structure and flow
7. `10-workspace-module.md` - workspace structure and flow
8. `11-planner-module.md` - planner structure and flow
9. `12-notification-module.md` - notification structure and flow

## Required Agent Behavior

Before implementing anything:

- Read the relevant context files.
- Inspect the existing codebase.
- Reuse existing architecture.
- Do not invent existing routes, components, schema fields, or services.

When changing the project, keep the implementation consistent with these documents. If the codebase has evolved beyond these documents, inspect the code and update the context only when the architecture has intentionally changed.
