---
source_name: AI Assistant Guide
date_authored: 2026-01-20
topic_tags: [ai, chat, commands, productivity]
---

# Using the AI Assistant

## What the Assistant Can Do

The AI assistant is embedded in your task management workspace. It can:
- **Answer questions** about your tasks, team progress, and deadlines.
- **Create tasks** — just describe what you need: "Create a task to update the login page by Friday, high priority."
- **Update tasks** — change status, priority, assignee, or due date: "Move the auth task to In Review."
- **Delete tasks** — "Delete the duplicate onboarding task." (Requires confirmation; undoable within 10 seconds.)
- **Generate status reports** — "Give me a standup summary for today."
- **Search semantically** — "What performance tasks are still open?"

## Command Examples

| What you want | What to say |
|---|---|
| Create a task | "Add a task: Design the new dashboard by next Monday, high priority" |
| Update status | "Mark the API integration task as done" |
| Change priority | "Set the login bug task to critical" |
| Delete a task | "Delete the old wireframe task" |
| Status report | "What did I complete last week?" |
| Find tasks | "Show me all blocked backend tasks" |

## Confirmation Flow

For destructive or irreversible actions (update, delete), the assistant asks for confirmation before executing. Reply with **yes**, **confirm**, or **ok** to proceed. After a deletion or status change, a 10-second **Undo** button appears at the bottom of the chat panel.

## Disambiguation

If your request matches multiple tasks (e.g., there are three tasks with "auth" in the title), the assistant will list them and ask you to be more specific. Use the full task title or the task ID shown in backticks.

## Limitations

- The assistant only has access to your organisation's tasks — it cannot see other organisations' data.
- It answers from task data in your workspace. For general knowledge questions outside task management, it will politely decline.
- Responses are based on retrieved task records. If a task doesn't appear, it may not have been indexed yet (indexing happens automatically after creation or update).
