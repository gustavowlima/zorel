# 061 Claude's own subagents, read-only and in sight

Status: implemented (2026-12-26, approved by the owner). No migration, no new contract field.

## What it does

1. An agent on Claude Code may use its native `Agent` tool to look things up in parallel. There is one kind, `helper`: it reads and
   searches files (Read, Glob, Grep) on a cheaper model. No edits, no shell, no Zorel tools, no helpers of its own.
2. Whatever kind the model asks for becomes that one, the person's own Claude Code agents included, since those may edit.
3. The reply waits for its helpers. One left in the background would answer after the turn is over, out of sight.
4. The chat shows each helper as a step with what it was asked, each file it reads under that name, and its answer.
5. Its tokens count in the reply, in its limit and in the budgets. The context meter doesn't move with them.
6. Stop ends them.

Work that edits stays with tasks between agents (058, 060).

## Known limits

- The estimated cost prices a helper's tokens as the agent's own model, so it reads a little high.
- Codex, Gemini, OpenCode and Antigravity: not turned on.
- The model's judgment about when to call helpers was not measured with a real account.
