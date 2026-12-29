# 064 Zorel's own MCP server

For any AI that speaks MCP; Claude Code is one of them. In the code, what holds a token is a "program"; the screens never say it.

Status: accepted (owner, 2026-12-29). First version built. Builds on 044/045 (artifacts, live editing), 014 (server mode). One new table.

## The problem

What people make with Claude on their own computer has no way into Zorel but by hand, and Zorel's artifacts have no way out to be
worked on there. claude.ai has no export that covers everything, and a model copying a file by typing it changes it.

## What it does

1. **Settings › Integration** (a team server only: the desktop's own engine has no fixed address) makes a token for one program: a name,
   read only or read and edit, valid for 90 days, a year or until revoked. It answers with the address and the token (and, for Claude Code, the command with both). The token
   shows once; the list says when each was last used; Revoke works at once.
2. **`POST /mcp`** answers that token and gives the agents' own artifact tools: list, read, create, and edit documents (with the
   tables inside them), sheets and boards, as the person who made the token and with the access they have now.
3. **Files go beside the model, byte for byte.** `zorel_file_send` and `zorel_file_get` answer a one-use address (10 minutes); the
   program sends or takes the file there with curl.
   - Markdown becomes a document, whose first version is the file itself.
   - CSV and Excel become a sheet. The original is kept with it: out of the library, found by a search, trashed and deleted with it.
     More than a sheet holds is refused, never cut.
   - Anything else stays the file it is, up to 50 MB.
   - With `artifact` and the `version` read, the file is that artifact's next version. Without them, a title the person already has
     is asked about instead of doubled.

## What it never does

- Delete or trash an artifact, change who sees it, run a command, answer an approval, or reach chats, agents and settings.
- Write over something it has not read: every edit names the version, and an artifact that changed since is left alone.
- Lose what was there: an edit is a version in the history.

## Decisions

- **A token, not OAuth, for now.** Claude Code and claude.ai both take a header. OAuth can come later beside it.
- **A public name for `/mcp` alone** (`ZOREL_MCP_URL`, 2026-12-29). Zorel is reached over a private network, and claude.ai calls from
  its own servers. At that name Zorel itself refuses everything but `/mcp` and its files, so a tunnel set up wrong exposes nothing: the rest answers
  only at the public URL's name, an allowed origin's and loopback, so no other spelling of the MCP name (a trailing dot) gets in.
- **A token is not a session.** It is a row of `programs` (a hash, a person, a role read at each request), known only to `/mcp`.
- **The person's own reach,** as in the app: the person set it up and drives the program.
- An export carries no program: one made for another server would open this one.

## Later, if asked

Tasks and chats with agents through the same server; OAuth; board pictures.
