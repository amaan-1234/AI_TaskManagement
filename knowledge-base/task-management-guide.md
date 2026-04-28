---
source_name: Task Management Guide
date_authored: 2026-01-15
topic_tags: [tasks, workflow, best-practices]
---

# Task Management Best Practices

## Creating Effective Tasks

A well-formed task has a clear title, an owner, a due date, and a priority level. Avoid vague titles like "Fix bug" — prefer "Fix login redirect bug on mobile Safari (iOS 17)". Good descriptions include acceptance criteria and links to relevant context.

**Priority guidelines:**
- CRITICAL: Production outages, security vulnerabilities, data loss risks — address within hours.
- HIGH: Blocking other team members or upcoming release milestones — address within one business day.
- MEDIUM: Important improvements without an immediate deadline — address within the sprint.
- LOW: Nice-to-have features or minor polish — schedule for a future sprint.

## Status Workflow

Tasks move through the following statuses: **To Do → In Progress → In Review → Done**. A task can also be marked **Blocked** at any stage when external dependencies prevent progress.

- Move a task to **In Progress** when you begin active work.
- Move to **In Review** when a pull request or deliverable is ready for review.
- Move to **Done** only after review is complete and accepted.
- If a task is blocked, leave a comment explaining the blocker and tag the relevant person.

## Recurrence

For repeating work (daily stand-ups, weekly reports, monthly billing reviews), use the recurrence feature. Set frequency (daily / weekly / monthly), day, and time. The system automatically creates the next occurrence when the current one approaches its due date.

---

## Working with Due Dates

Due dates are optional but strongly recommended for tasks that are part of a sprint or milestone. The task list automatically highlights overdue tasks in red. Use the sort-by-due-date toggle to see what's most urgent first.

## Tags and Categories

Tags are free-form labels for cross-cutting concerns (e.g. `auth`, `performance`, `mobile`). Categories are predefined buckets: Work, Personal, Health, Finance, Other. The AI assistant can suggest both automatically when you create a task.
