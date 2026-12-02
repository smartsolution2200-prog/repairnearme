# RepairNearMe: Instructions for Claude Code

## About the project

RepairNearMe is a location-based marketplace that connects customers with electronics repair partners. It launches first in Copenhagen, Denmark.

The full requirements are in `docs/REPAIRNEARME_MASTER_SPEC.md`. That spec is the source of truth. If a task conflicts with it, stop and ask before going further.

## Before you start any task

1. Read `docs/PROJECT_STATUS.md` to see what is done, what is broken and what comes next.
2. Read only the parts of the master spec and the codebase that the current task touches.
3. For a large change, post a short plan and the list of files you expect to change, and wait for approval.

## Rules

### Scope
- Work on one feature at a time.
- Do not start unrelated features on your own.
- Do not rewrite or reformat files that the task does not need.
- Ask before any major architectural change.

### Code
- Use the existing architecture, and reuse existing code and components before writing new ones.
- Prefer small, focused changes that keep working functionality intact.
- Do not hardcode prices, commission rates or partner limits. Read them from configuration or the database.
- Do not install a new dependency unless there is a clear reason, and state that reason.
- Keep every screen responsive and accessible (keyboard navigation, labels, contrast).

### Security and data
- Enforce authorization on the backend for all customer, partner and business data. Never rely on the frontend to hide data.
- Customers see only their own data. Partners see only their own jobs and payouts. Admin data stays admin-only.

### Honesty
- Never fake payments, GPS tracking or payout confirmations. If a real integration is not ready, show a clear "not available yet" state.
- Never say something is implemented unless it has been tested.
- Test each feature before calling it complete.

## After you finish a task

Update `docs/PROJECT_STATUS.md` with:

- Completed work
- Files changed
- Tests run and their results
- Outstanding problems
- Next recommended task

Then stop and wait for the next instruction.

## How to report

Keep terminal output and explanations short, and do not print whole source files. End each task with this report:

1. **Completed:** what was done
2. **Files changed:** the list of files
3. **Tests:** what was run and the result
4. **Remaining issues:** anything still broken or unfinished
5. **Next task:** the one task you recommend next

## Note for the project owner

Claude Code cannot switch its own model. To use Sonnet for routine implementation, choose it with `/model` before starting the task, and switch to a stronger model for planning or tricky work.
