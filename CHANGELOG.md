# Changelog

What changed in each version of Zorel. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org) (while in 0.x, a minor version may change things). Each
section is also the release's notes on GitHub.

## [Unreleased]

### Security

- **On a team server, only an admin can add a connector that runs a program.** A member's own connector of that kind stops working: ask an admin to add it for the team.
- **A connector that gets a new address or program asks for the keys again,** so a saved key only goes where it was given. The activity log no longer keeps an address's token.
- **A routine uses its creator's accounts,** also when it runs in a conversation of someone else.
- **Telegram: each connected account gets only what belongs to its person,** and answers only their requests. On a team server, connect Telegram again after updating.
- **Only an admin lends an agent a folder of the server,** and only inside the folders the server allows.
- **Text from outside keeps an agent on its narrow access** when you try a reply again, give it access or connect a service.
- **A browser that is signed out stops getting notifications,** and someone you stop sharing with loses the open document at once.

### Changed

- **Zorel has a new design.** Everything is still there, with more room and less noise: a slim bar of icons instead of the wide sidebar,
  your projects and channels in a column you can fold away, one main thing leading each screen, and clear lists. Agents have new
  square faces, and colour now means something: amber waits for you, green is working or done, red failed.
- **Every screen now works like a window of a desktop app.** A fixed header has back and forward, the search, your notices and your workspace, the same
  everywhere. Under it, one slim bar holds where you are, the tabs and the actions. Lists are
  cards whose titles stay in view, and a project, an agent and a conversation show their details in the same side panel. Panels slide open and closed
  from the same button, keep one width whatever they show, and an agent's task opens inside the panel, with a way back. Labels and buttons no longer get selected like text, and right-click opens Zorel's menus.
- **Tables are now sheets.** There are three kinds of artifact you edit: documents, sheets and boards. A table you already have becomes a sheet by itself when the
  server updates, with its lists and their colours, dates, checkboxes, column widths, comments and version history. Inside a document, `/` now adds a sheet you edit in place.
  A table's saved filter and sorting are not carried over: in a sheet each person sets their own. Agents and connected programs use the sheet tools for all of them.
- **Simpler toolbars in documents, sheets and boards.** Undo, redo and search sit at the top, in the same place in all three; the bar below keeps only editing tools, with one Insert menu. On a board, a click on the zoom level goes to 100%.
- **Dropdown lists show as coloured pills.** Each option gets its own colour, also in the list of options; a conditional formatting rule or the cell's fill sets another.
- **Choosing an agent looks the same everywhere,** with its face and role, and menus and dialogs share one style.
- **One size for everything.** Text, buttons and fields follow one scale on every screen, tabs and switches each have one look, and the message box in a conversation
  is the one from Home. Scrollbars show only while you scroll; an edge that fades says there is more.
- **Replies are easier to read.** Titles stand out from the text, tables have clean rows with numbers lined up, and tables, code, drawings, changed files and
  the browser share one frame and one width. The buttons under a message line up with its text.
- **A request split in parts says more in less space.** Its card is narrower and shows who is working, the time so far and about how much is left. Open it for
  each step, who has it and how long it took.
- **An agent's steps read like a list of what it did:** a check or a cross on each, plain words instead of tool names, what it was about and the time.
- **Notifications open under the bell,** over what you are doing, and their page is one press away.
- **The task board has clear lanes** with an icon and a count, and each card shows its state, who has it and what is proven. A task opens in a window of its own,
  with its conversation on one side and its details on the other.
- **Projects and channels are easy to tell apart** in the sidebar: a folder for a project, # for a channel. Rest on an @name in a conversation to see who that agent is.
- **Home's right column is clearer:** who is available, your day and what happened since the last summary are cards like the ones beside them.
- **Usage is redrawn:** the period's numbers in one line, one chart, then agents and accounts. Rest on its icon to see how much of each account's limit is used.
- **The catalogs of agents and connectors are easier to browse,** by kind and with a page for each. Adding a connector of your own asks where it runs and how you
  sign in, in plain words, and a pasted .env fills the variables.
- **Routines show their path as steps,** and each run is a line of steps with a check, a cross or the error where it stopped.
- **One card for everything that waits for you,** in the conversation and in Notifications: what the agent wants, exactly what it holds, what happens if you allow it, and the action
  on the button. Ask for a change says no and tells the agent what to do instead. Once decided, it folds into one line.
- **See what an agent does in its browser.** A small window in the conversation shows the page, live while it works, with the agent's cursor and its last action; press it to see every action. Take over from the card or the panel; the page has a blue edge while it is yours, and Hand back returns it.
- **What an agent keeps in memory shows at once,** as a quiet line under its reply with Undo. Press it to read it whole, edit it or move it.
- **Memory's pages and map are redrawn,** and names on the map no longer cover each other.
- **A meeting reads like a conversation:** notes and tasks first, then the transcript in bubbles you can select and copy.
- **On a board, what you select gets a straight box** with a handle on each corner, whatever its shape.
- **Sharing, version history, comments and embedding follow one design,** and colours are picked the same way in documents, sheets and boards.
- **Inviting someone to the team** is a button at the top, and the invite shows each link with its own Copy.
- **Zorel Notes must be signed in to Google before it joins your meetings.** Members' own bots still join as guests.
- **On a phone the conversation takes most of the screen.** The header and the message box are slimmer, replies use the full width, and who answers and
  the model show when you tap the box. On an iPhone text is a little smaller and still follows the size you chose in the system.
- **In a conversation the agent's face sits beside its name,** and the reply uses the full width, in line with the message box.
- **A reply that fails because its AI is signed out says so,** with a button to connect the account. Use another model opens the same model picker as the message box.
- **When you take over an agent's browser you can now drag:** sliders, maps, selecting text. On a phone, drag sideways, or in the phone app hold a point and
  choose Drag from here. Sites also open in the language you use Zorel in.
- **A search for a word finds it with or without accents** in conversations.
- **The Agenda and Routines calendars fill the window,** and the task board scrolls without bars.
- **In a conversation, an agent's work sits inside its reply.** One line says what it is doing now, or how long it worked, and opens to
  every step. When an agent needs your permission, it asks right there. The panel beside the conversation starts with the steps and the results.
- **On a phone, Zorel has tabs at the bottom:** Home, Chats, Tasks, Agents and More.
- **Zorel has a new logo:** an agent in a speech bubble, with its team behind it. It replaces the old marks everywhere: the icon, the opening screen,
  the page shown without a connection, the pages that finish connecting an account, and inside the phone app. While Zorel opens,
  the team steps out from behind the agent, which looks around, over a line of time.
- **A new sign-in.** A day of work moves beside the form, and signing in completes it. Zorel remembers who signed in
  on that browser and asks only for the password, says when Caps Lock is on, and explains a forgotten password right there.
- **New first steps.** Pick what to hand off with a tap, and the page shows what your agent will do and what it may do without asking.
  Connecting an AI is now the last step, and the answers are kept if you leave to add an API key.
- **Tabs, buttons, fields and switches are redrawn.** Tabs have a coral line under the open one, the chosen option sits on a raised pill
  that slides, and corners are rounder. The page is near black and cards sit a step lighter on it, menus are grey until you point at a row, and the box on Home shows who, where
  and which model on a strip of its own. Main buttons are now white, and colour
  tells time: silver has passed, coral is now (the open tab, the current hour, your cursor), violet is ahead. How much a model
  reasons is set on a slider that names every level, and the model list starts with the current models.
- **Documents and tables are easier to read.** Text is larger with clear headings, tasks have the app's check boxes, tables lose their heavy grid,
  and a new record is one press away at the end of the list. Long titles no longer overlap on a phone.
- **Usage shows where you are heading.** Its chart starts with the total so far and an estimate of the next 7 days at the current pace.
- **Tasks are grouped by what they need:** waiting on you, in progress and to do ("Queued" is now "To do"). "Mark as done" moved into
  each task's "⋯" menu. Routines that failed come first and say how many times in a row, and Usage starts with your subscriptions.
- **Zorel in a phone's browser is easier to read and to use.** Text follows the size chosen on the phone (iPhone and Android), titles are no longer
  repeated, buttons sit in one place at the top, tabs that don't fit fade at the edge, and names are no longer cut in lists. Agenda opens
  on the day and Routines on the list, the month shows dots, and an artifact's bar takes one line.

- **The phone app has the new design too:** white main buttons, your messages in a calm grey bubble, coral for now, and a model list that
  starts with the current models and shows how much of each limit is used.
- **Sheets, date pickers and check boxes follow the new design,** with lighter grid lines and one check box everywhere.

### Added

- **See your team work on a request, as a map.** Who asked whom, who works now, who waits for you and what each one delivered: press an agent to see its part, and answer it right there.
  Open it from "See the team at work" over the message box, or later from a reply's Details. Time, beside it, now shows the whole team too. It works on a phone, with your fingers.
- **WhatsApp, with your agents answering.** Link a number in Settings › Connectors, or from “Customer chats”, and choose which conversations your agents answer; the others stay only on your
  phone. "Customer chats" lists every connection in one place: approve what an agent wants to send, tell it what to change, or answer yourself. Each message says
  who wrote it. Play voice messages right there, faster if you like, and read their transcript, made on Zorel's own computer with the same voice model as dictation; photos and files only say that they came. WhatsApp does not support this kind of connection and can block a number: use one that is not your personal one. The installers do not carry its program (`native/whatsapp`, under GPL-3.0) yet.
- **Speak instead of typing.** The message box has a microphone: say it, and your words come as text for you to read before sending. The first time, it offers
  the voice model to download. The audio is turned into text on the machine where Zorel runs and is not kept.
- **Agents can make interactive pages:** a simulator, a calculator, a chart to explore. The page runs right under the reply, opens over the conversation, and keeps
  its versions like any artifact. Html files you upload run too. A page is shut off from Zorel and from the internet, and a link in it asks before opening.
  Pages run in the browser and in the phone app; the desktop app still shows them without their moving parts.
- **Search in Tasks and in Agenda,** by title.
- **Public links for artifacts,** on a team's server: anyone who can reach the server opens a read-only page, with an expiry or a password if you want. An admin allows them first.
- **Delete a whole thread of comments** you started, from its menu or with the Delete key.
- **Drag an artifact onto a folder,** or use "Move to…".
- **A colour for each project's folder.** Pick it in the project's "⋯" menu in the sidebar; everyone sees it, on the phone too.

### Fixed

- **Telegram can be connected from Settings › Connectors.** Its page had no way in from the menu.
- **A connector's copied link opens its page,** not Home.
- **Memory no longer keeps what you say as a test,** as an example or for one answer only. How you like to be answered is always kept about you, never in one agent's notes, and the note in the conversation says where it was kept.
- **A routine that stopped to ask you something delivers its result** when it ends, on every channel you chose.
- **Saving a document fails out loud:** when the disk or the database refuses a version, Zorel tries again instead of counting it as saved.
- **A big sheet with a lot of formatting no longer stops the server** while it saves.
- **TODAY and NOW show the real date** in what is saved and exported, and a CSV from Excel in Portuguese opens with its columns and numbers right.
- **Saying yes to a request never writes over what changed while it waited:** the agent looks again first.
- **Deleting a conversation keeps its copy of the project when it has files of yours git ignores,** like a .env.
- **Stop also stops a reply that had not started,** a stopped reply counts what it spent, and a task handed to a teammate is not lost in a restart.
- **Search finds words with or without accents in every alphabet,** and other people's conversations no longer push yours out of the results.
- **A restart of the server no longer empties the screen:** titles and lists stay while it comes back.
- **When an agent's program is not installed,** the reply says so and how to fix it.
- **Back finds a page where you left it** instead of at its top, on the computer too.
- **Copying from one board to another keeps everything.** A pasted picture now belongs to the board it was pasted in, so it stays when the
  first board is deleted and everyone who sees the second one sees it. Lines you routed by hand land with their shapes, a pasted group is
  a group of its own, and what you paste in an empty board is shown whole. Moving and duplicating keep hand-routed lines in place too.
- **The sidebar no longer opens with empty lists.** While your projects and channels load it shows their shape, then all of them at once.
- **Routines no longer runs past the edge of a phone's screen,** and an agent's name can be read inside your own message.

## [0.8.15] - 2026-12-29

### Security

- **On a team's server, only the owner exports or imports the whole workspace.** An admin could, and the file held everyone's
  open sign-ins and private chats. The file no longer carries any sign-in.
- **A paired phone can't get around the computer's own limits** with an address written in an unusual way. If you paired a
  phone you no longer have, remove it in Settings.
- **Removing an admin, or lowering their role, cancels the invitations still open,** so none of them can bring the person back.
- **Codex asks before moving a file out of the project's folder.**

### Added

- **claude.ai can work with a private Zorel's artifacts:** `ZOREL_MCP_URL` gives Zorel's MCP server a public address of its own, where nothing else of the server answers. Integration shows that address, and wrong tokens are slowed down. With it set, the app and the API answer only at your public address, at allowed origins and on the machine itself, not by its IP or another name.

### Changed

- **An artifact's history keeps one version per person every five minutes of editing,** not one per pause. Versions you
  named, restored, shared by a link or that came from an agent all stay.

### Fixed

- **A message that can't be sent is no longer lost.** It goes back to its chat with its files, even if you moved to another
  chat or started writing something else. On the phone it stays in its chat, with Try again, until you close the app.
- **A queued message that fails waits for you** instead of trying again without end, and trying again doesn't post it twice.
- **Coming back to a chat no longer sends your queue** while a reply is still running.
- **On the phone, a file that failed to upload stays** in the box when the rest of the message goes.
- **Restoring a version keeps what was typed just before it,** as a version of its own. Nonstop editing is now saved every minute.
- **A slow upload no longer holds up everyone else's saves.**
- **Meetings are dated in your time zone.** One at night could get the next day's date, and its due dates with it.
- **A sheet downloaded as CSV can't run a formula hidden in a text cell** when it opens in Excel.
- **Freeing up space keeps what your routines produced:** their steps' outputs were taken for files of deleted chats.
- **A routine no longer hangs** when its reply is cancelled while it waits in the queue.
- **A routine that watches a connector handles every message,** also when more arrive at once than it can queue.
- **A one-time routine whose chat was busy at its time runs a few minutes later.** Before, it turned off without running.
- **A long command that says nothing (a build) is no longer cut after 10 minutes;** it now has an hour.
- **Codex answers right after a Stop:** when Codex still spoke of the turn you stopped, your next message could end at once with "Codex interrupted the turn".
- **Updating keeps the settings you added:** lines of your own in `zorel.env`, and in Docker the `ZOREL_*` variables you gave the container, stay.

## [0.8.14] - 2026-12-29

### Added

- **Zorel has its own MCP server:** any AI that supports MCP (Claude Code, Codex, Cursor) works with your artifacts. Create a token in Settings › Integration (on a server) and it sends files to Zorel, lists, reads and edits documents, sheets and boards. Files arrive byte for byte: Markdown becomes a document, CSV and Excel a sheet with the original kept, HTML a page, and sending again makes a new version. Each token is read only or read and edit, and you revoke it at any time. It can't delete, share or run anything. A diagram copied to a board keeps its layout: board items take an exact place and size. The AI, like Zorel's own agents, can also look at the board as a picture and fix what is off.
- **A sidebar with only what you use:** Memory and Artifacts now wait in More, which opens beside the sidebar. Customize sidebar, in there, chooses which places stay. The first five projects, and the first five channels of each, show, the rest under Show more, and each can be pinned to the top or hidden. One that is open or waits for you always shows.
- **An update waits for your call:** when a call is being recorded, Update says which one and offers to update once it ends and its notes are written. You can call the wait off.

### Changed

- **Each project is a section of the sidebar,** with its channels right under its name and the ones in no project under Channels, at the end. A channel in bold has something new. While agents work in it, or one waits for you, their faces show under its name with what is going on. New project is in the + of Channels.
- **Ordering the sidebar is smooth:** the row follows the pointer, the others make room and an outline shows where it will land. Escape puts it back.
- **A new version shows at the foot of the sidebar,** with its download and installation, not in a strip over the screen.
- **Meetings at the same time sit side by side** in the agenda. When they don't all fit, the last column says how many more there are and opens them.
- **A board is readable from afar:** zoomed out, lines, arrows and frame titles shrink with the drawing and no longer cover it.

### Fixed

- **An agent no longer overwrites after a deletion it didn't see:** deleting something in a document, sheet or board now counts as a change, so an edit made from before it is refused and the agent reads again.
- **A CSV opened as a sheet keeps its codes:** "007" and long numbers stay as written, and up to 20,000 rows come in (it was 2,000).
- **Agents read a board whole:** long notes no longer lose their end without a word, arrows with a loose end show, and a big board starts with a map of its frames and how they are linked, to be read one by one.
- **A document of several pages downloads as Markdown,** its pages one after the other. Before, the file had Zorel's own data inside.
- **The Google sign-in of Zorel Notes sets itself up:** a server installed without Docker now gets Xvfb, xdotool and FFmpeg
  from the installer and from each update. If one is still missing, the window says which and the command that installs it.

## [0.8.13] - 2026-12-29

### Changed

- **Zorel in a phone's browser feels like an app:** large titles, the whole navigation in one menu opened by the Zorel mark, screens that slide in and back, menus that rise from the bottom and close with a drag, larger text and quieter lists.

### Fixed

- **Connecting an MCP server an agent asked for by its address:** Connect opens the custom connector's form with the address and a name filled in, and adding it goes straight to the sign-in. Before, it only opened the connectors page. A service from the store opens on its own page.
- **The agent goes on by itself once that server is connected,** whatever you called it, and only after you sign in.

## [0.8.12] - 2026-12-29

### Added

- **Agents can come back at a time you agree on:** ask one to look again in 30 minutes and it ends its reply, then goes on by itself when the time comes. The chat shows the time on one quiet line, with Cancel; a request's card and Tasks say until when it waits.

### Fixed

- **On the phone, a task with a command left running no longer reads as Queued:** in Tasks it sits under Waiting and says what it waits for. One whose reply failed reads as Blocked, as on the computer.
- **Writing in a phone's browser:** the cursor stays beside the letters and the text is level with the buttons; Enter breaks the line, and Send keeps the keyboard open. The page no longer slides with the keyboard open, nor zooms on a double tap.

## [0.8.11] - 2026-12-28

### Added

- **One card for each request:** when what you asked is split between agents, the chat shows one card with how far along it is, who does each part and how it stands, in place of a line for each hand-off and a card for each report. It keeps up by itself, grows when the plan does, and folds to its title at the end. It uses no tokens.
- **Answer without losing your place:** a part that needs you has a small Answer button; the question opens over the chat, and closing it answers nothing. While the card is off the screen, a line over the message box says how it goes and brings the same button.
- **Agents leave long work running and come back:** a test suite, a build or a deploy no longer holds the reply. The agent says what is
  running and ends; the chat shows it on one line, with the time and Stop; press it to see its output live beside the chat; on a request's card and in
  Tasks, its task says what it waits for; and when it ends, the agent goes on by itself. It asks before
  running, as for any command, and separately for the internet. If Zorel closed midway, the agent is told and decides: nothing runs twice by itself.
- **A part's details beside the chat:** press it to see its result, its subtasks, what counts as done and its own conversation.
- **More than one account per connector:** connect a second GitHub, Notion, Linear and so on from Manage or from the store, and give it a name ("Work"). The accounts of a service show as one group, each with its own access, test, name and disconnect. Agents see the account in the names of its tools, and a new account gives them nothing until you allow it. On a server, a project's repository uses the GitHub account that reaches it, and a new project lists the repositories of all of them. Google Calendar still takes one account.

### Changed

- **Questions and permission requests are tidier,** in the chat and in Notifications: one column, and your own answer as the last of the options.

### Fixed

- **A task whose reply failed no longer reads as Queued** in Tasks: it reads as Blocked.
- **Two connectors with the same name no longer mix:** an agent's call could reach the other one's account. Your own and the team's now read "GitHub · personal" and "GitHub · team" to the agents and on the approval card.
- **Reconnect says when there was nothing to sign in to:** a sign-in that is still valid is renewed without opening the browser, and the page now says so and how to use another account.
- **A long result cut in the middle of an emoji no longer breaks the reply:** the cut now falls before the emoji, in tool results, knowledge pages, diffs and what the team router reads.

## [0.8.10] - 2026-12-28

### Added

- **Private GitHub repositories on a server:** connect GitHub in Settings, Connectors, and that is enough to make a project from a private repository, push its commits and open pull requests from the chat's Git panel. Each person uses their own key; it goes only to github.com, and is never kept in the project or given to an agent. Commits made in the clone carry your GitHub name, with the address GitHub gives to keep yours private.

### Changed

- **A new project asks only what matters:** its name and, if there is one, its repository, picked from a list of yours or pasted. It no longer asks where the files live: Zorel sets the folder up, and choosing one yourself is under Advanced. In the app on your own computer the folder stays in sight.
- **A project shows the repository it follows,** with a link, instead of a folder on the server you can't see.
- **When GitHub refuses, Zorel says what to do:** connect it, make a new key, or let the key reach that repository.
- **Making a GitHub key takes fewer steps:** the link opens GitHub's form with the permissions already chosen; pick the repositories.

## [0.8.9] - 2026-12-27

### Added

- **Forgot my password:** the sign-in page has a link that says how to get a reset code, and `zorel pair` prints a link to set a new password.

### Changed

- **An agent's access in plain words:** its page asks when it should ask before editing or running commands (Always, Only outside the project, Never), and web search, the browser and the isolated Linux are switches. The same words are used everywhere, on the phone too. What each agent may do is the same as before; "This computer, unlocked" now reads as Never, which is what it was.

### Fixed

- **After setting a new password, Zorel says which e-mail to sign in with.** The reset page no longer asks for an e-mail it would ignore; it asks only when the account has none.
- **In the browser, Settings shows only what works there:** the app version "0.0.0" with its update check, and the startup options, are gone from it. The server's version stays.

## [0.8.8] - 2026-12-27

### Added

- **Notifications in the browser, with Zorel closed:** when an agent needs you, a task comes back done, or a long answer is ready, your phone or computer tells you, and a tap opens the right chat. The notice never says what the chat is about. Turn it on in Settings, Notifications; on an iPhone (iOS 16.4 or later), Zorel has to be on the Home Screen first. The app's icon shows how many things wait for you.
- **Zorel suggests installing itself:** on a phone or tablet, the home screen shows how to install it as an app, with a button where the browser allows one.
- **A page of its own when the server can't be reached:** it says what to check, such as Tailscale, and tries again by itself.

### Fixed

- **Back from a locked phone, Zorel is up to date:** it reconnects at once and reads its lists again. Before, it could take a while, and a request made meanwhile might not show.

## [0.8.7] - 2026-12-27

### Added

- **A `zorel` command on the server:** `zorel update` installs the latest version, `zorel status` shows the version, the address and how the last update went, `zorel pair` makes a code for another computer or phone, and `zorel logs` shows what the server wrote. A server you already have gets it with this update.

## [0.8.6] - 2026-12-27

### Added

- **Zorel in a phone's browser:** every screen now fits a phone or a tablet. On a phone, the sidebar is a menu that opens from the top bar and takes no room when closed, panels fill the screen, and Settings shows the list or the section, with Back. Buttons and menu rows are taller for a finger.
- **Install Zorel on the home screen:** open your server's address on the phone, then Share, Add to Home Screen in Safari, or Install in Chrome. It opens in its own window with Zorel's icon. It needs a connection, and doesn't send notifications yet.

### Fixed

- **A reply's error fits a narrow chat:** a long error could run over the buttons beside it.

## [0.8.5] - 2026-12-27

### Added

- **Agents build parts of the same project at the same time:** when a team splits a goal, each part that edits files gets its own copy of the project, with your uncommitted work in it. As the parts finish, Zorel joins them into the project folder without a commit, so you review everything in Diff. If two parts changed the same place, the agent that finished second settles it before the lead goes on. A part that got blocked stays in its copy, for you to merge or discard. In a folder without git, the parts take turns.
- **Claude agents call helpers to read:** when a question splits into parts, an agent running on Claude Code can send helpers that search and read the project at the same time. Each one shows in the chat with what it was asked and what it reads. They can't edit files or run commands, their tokens count in the reply, and Stop ends them too.
- **Choose how many tasks run at once:** Settings, General has a limit for how many tasks one chat can have given out and still wait for, from 1 to 12. It was always 4.
- **A team goes on after its agent fails:** when an agent can't answer and the team's goal is still open, Zorel calls it again by itself, after 1, 5 and 15 minutes, or when the account's usage limit resets. The chat shows when, and you can cancel. If it keeps failing, or it's something only you can fix (signing in, billing, a token budget), your phone hears that it needs you.
- **Notifications tell what happened:** which agent stopped, why, when it tries again and when Zorel called it again. The history now goes back a week, day by day.

### Fixed

- **An agent's copy of a project keeps working when another copy goes:** removing one copy made git forget the others, so git stopped working inside them.
- **Claude agents can run commands that write in their copy:** on Linux, the terminal of an agent working in a copy could read but not write there, nor in the agent's own folder. Editing files already worked.
- **Running a script opens a terminal that really runs it:** the command was typed before the shell was ready. When Oh My Zsh asked about an update, it took the first letter as the answer and the rest failed. The command now waits for your answer.

## [0.8.4] - 2026-12-26

### Added

- **Update the team's server from the app:** when a new version is out, an owner or admin presses **Update** in the notice or in Settings. It downloads while everyone works, Zorel closes for about a minute, and comes back by itself. If the new version doesn't start, the one before comes back with everything as it was, and Zorel shows why. Only versions signed by Zorel are installed. On a server you already have, run the install command once more to turn this on.

### Changed

- **Agents go on after Zorel restarts:** closing or updating Zorel in the middle of a command puts the reply back in the queue, and it goes on by itself when Zorel is back.
- **A server that loses power during an update** goes back to the previous version by itself when it starts again.

## [0.8.3] - 2026-12-26

### Added

- **Zorel updates itself:** a new version downloads by itself, and a notice says it is ready, with **Restart now**. Nothing restarts on its own, and it asks first while an agent works. This version still has to be installed once with the command on zorel.dev; the next ones arrive by themselves.

## [0.8.2] - 2026-12-26

### Added

- **A real code editor in Files:** colours for each language, line numbers, find and replace, and several cursors, fast in large files too. Coming back to a tab keeps its undo history, and long lines can wrap.
- **A provider's page shows what each subscription has used:** every limit with its bar, percent and when it renews, read when you open it.
- **A task opens beside the list:** its state, who does it, where it came from and its work as it happens, where you can also answer. One that hasn't started shows the detail you wrote.
- **Invite agents:** one dialog, in a project and in a chat's "Who answers", to bring in agents you already have. From a project's chat, one from outside also joins the project, and the dialog says so.
- **What isn't committed yet** shows at the top of a chat's Diff tab, file by file with its diff, whoever made the change.
- **Updating a provider's program** shows how much was downloaded, then that it is being installed, and says when it is done. You can leave the page meanwhile.

### Changed

- **A team's lead takes a goal to its end**, whatever the work: it gets every message that calls no one, splits the goal, hands the parts out, hears back once when they're all in, and goes on until it's met. It stops to ask only what you alone can decide, and after 30 turns without you. An approval you haven't answered in 5 minutes no longer holds everyone: the lead goes on with the rest, and the approval stays yours.
- **A task says what counts as done.** The agent writes a short list, "Done when", and marks each item with what proves it: the test that passed, the file, the link. You see it in the task, and how much is proven on its row. A task with an item unproven doesn't count as done, and a goal doesn't close with one.
- **A goal with several parts closes only after a teammate approves the whole**, and if the project's files change after the approval, it needs a new one. The parts handed out for a goal close with it, instead of staying open on the board.
- **The lead leaves each one's work to them**: the text to who writes, the tests to who tests, also when it could do it itself.
- **An agent opens its project's own site to test it without asking**, when it works at Project only or more. On a team server that holds for work an owner or admin asked for; a member's still needs an admin's OK. A command that publishes, deletes or downloads still asks.
- **On a team server, an agent can open the site it is running** (its preview) in its browser, and so can the teammates on the same work. Everything else on the server's own network stays closed.
- **A teammate's question goes first to the agent that gave it the work**, and to you when that agent can't answer. A task carries what was asked around it, and an earlier one can go on where it stopped.
- **What an agent asks stays where it asked.** The card is in the reply, no longer fixed above the message box, and says who asks. Once answered it stays there, quieter, with the request as it was and your answer: allowed or denied, by whom and when, or the option you chose, also after a reload. A teammate's request in a task shows under that task, to answer without opening it. While a card is out of sight, a small button says who asks and goes to it.
- **Lead's check** (the faces in a chat's header): off until you choose an hour; then the lead looks at the open work and moves what is stuck.
- **Dialogs end in one foot**: a band with the buttons, the same everywhere; lists to tick (invite agents, new channel, teams) lost their box and show each role under the name.
- **Who answers** (the faces in a chat's header) shows each agent on one line with its role, and no longer offers a team that is already there.
- **An agent created or changed from a chat shows at once on every screen**, with its name and face, and so do routines made there. Its step reads "New agent: Lia" instead of the tool's name.
- **Code in a reply has its language's colours**, the same as the editor's.
- **What you allowed or refused shows on the step that asked**, not in lines after the answer.
- **An agent proposed in a chat** has a cleaner card, inside the reply of who proposes it, and its pencil opens the same form you create agents with: name, role, instructions, model, access and tools, all yours to change before Create.
- **The list of what a chat keeps running** is tidier: each with its face or icon, what it is doing and its memory, and an icon to stop it.
- **One search in Files** finds files by name and the code inside them, with the arrows walking the results. It replaces a tab and a field that searched different things. The tree is tighter, shows its levels, marks the open file and folds all folders at once.
- **Diffs read like the editor:** the language's colours, the words that changed marked, and clear green and red. Changes is now called Diff. The "+" beside a line, or a drag over the line numbers, comments on it.
- **The side panel keeps what you opened:** closing it, going to another chat or reloading brings its tabs back, and a closed panel keeps its open files. When its tabs don't fit, arrows and a soft fade show there are more.
- **Files opens at once**, with the list it already knows, and reads it again behind.
- **Fewer solid buttons beside a chat:** saving a file, seeing its changes and opening it in its app are icons, and actions repeated in a list are quiet.
- **Signing in to a provider** has its own window, the same for every one: two steps, a button that opens the page or copies its link, a warning when a code doesn't work, and it closes by itself. In the first run on a server it also shows the code, which was missing.
- **Skills and Vault lists:** the whole row lights up and opens, and a skill names its agents only when it is limited to some.
- **A design pass over every screen:** one style of section headings, one blue action per view, lists that say a state once, questions from agents with who asked and full width, and clearer texts across Settings, Projects, Usage, Agents and Routines.
- **One look for what is chosen:** every tab and view switch shows the choice with the same lighter grey, a filter or button that is on is blue, and the terminal wears the app's palette. An agent's full access is said in amber text, without a frame around the row.
- **New greys:** the app's surfaces and texts lost their blue tint. The frame, the page and the cards are now neutral dark greys, each a clearer step from the next, and blue is kept for actions, focus and what is switched on.
- **Quieter fields:** every text box and list wears the same thin edge, which brightens under the pointer, and switches that are off no longer look disabled.
- **Windows that only show something** close with an X at the top, instead of a Close button at the bottom.
- **Search floats over the page** instead of pushing it down when it opens.
- **A page's controls are in the header:** tabs, filters and buttons of Tasks, Agents, Projects, Memory, Connectors, Vault, Devices and Skills moved to the top bar, always in the same place.
- **Sharper alignment:** a screen's title and buttons line up with its content, page actions are all the same height, boxes share one corner, and every page starts at the same height.
- **Conversations are tighter:** less empty space between messages, and a step says it failed, or how long it took, right after its title.
- **Sidebar:** a project's chats line up with the project and the channels, so there is one column of names and more room for them.

### Fixed

- **"Every day at 7" is 7 where you are.** A routine or reminder you ask an agent for used the server's clock when the server was in another time zone. Now it keeps the zone of who asked, read from their browser or phone, and the card says it: "every day at 07:00 (Brasilia Time)". A routine made before keeps its old hour until you change its time.
- **Pause all agents, then Resume:** what the pause cut now goes on from where it stopped, in the same reply. Before, it stayed interrupted, a teammate's cut task went back to whoever asked as "ended without an answer", and a queued message could start while everything was paused. The reply shows as paused meanwhile, and Stop on it ends it for good.
- **A command cut midway** by the pause, or a tool cut by Stop, says "interrupted" instead of "refused" or "failed", and the agent checks whether it took effect before doing it again.
- **A teammate that ends its task on a word along the way**, without the result, is asked once to hand it in, instead of that word going back as the answer.
- **The project of the open chat folds** in the sidebar; it ignored the click. While folded, its row is marked in the chat's place. A row you clicked no longer keeps its buttons after the pointer leaves.
- **Providers** lists each provider once, with how many accounts are connected and how many agents run on it. It used to say 0 agents.
- **An approval in a chat shows what it approves:** the whole command, or the lines an edit takes out and puts in, and the folder. Notifications no longer cut a long command.
- **Full access given while a reply runs** counts for the rest of that reply, instead of only from the next one.
- **Routines' week** no longer cuts the second line of each run, and the time lines pass behind the runs.
- **A routine that failed** says so in your language on Home and in the week, instead of repeating the technical error. The run's own page keeps it.
- **Spreadsheets:** the tool bar has its own strip instead of covering the last rows.
- **Project agents:** the row's menu is the standard three dots.
- **Buttons side by side match:** Cancel has a fill like the button next to it, in every dialog and form. The open tab beside a chat has the tone of a reply's bubble, and the mark of an unsaved file turns into the X under the pointer. Diffs use the panel's whole width.
- **Deleting a file** says Delete, with Undo right after; it used to name a trash that isn't anywhere in the app.
- **Pin to the title bar works:** a pinned tab or terminal now shows at the top of the chat. Pressing it opens the panel there, pressing it again closes it; the menu used to save the pin and show nothing.
- **Drawings in replies:** a Mermaid diagram or an SVG an agent writes is drawn in the reply, with its code, copy, download and a large view to zoom. SVG files open as pictures too.
- **Reply to a message:** an arrow under each message quotes it over the message box, and what you send shows the quote in its bubble; pressing it goes to the original. In a chat with several agents, the agent you quote is the one who answers.
- **The reload icon** is a clean round arrow, and the browser's tabs no longer touch the top edge in full window.
- **A set of changes no longer shrinks inside its card** when you press its title.
- **The side panel's options appear together and at once.** They used to come one by one, starting with the browser alone. That option is now called just Browser.
- **Diff, Pull request and Worktrees** are offered again in a chat whose project has git: the panel asked for it before it knew the folder, and never asked again.
- **Signing in to Claude and ChatGPT on a server** opens the right page: the link carried invisible terminal codes, so it landed on an error or on ChatGPT's home.
- **A provider whose program is missing** says so and offers to install it first, instead of a sign-in that could only fail.
- **Full window** in Files and in the agents' browser fills the whole window, instead of staying inside the side panel.
- **An agent's steps** show only their titles; the command and its output open when you press one. The summary line no longer breaks into three.

## [0.8.1] - 2026-12-24

Fixes from the first real use of 0.8.0 on a Mac.

### Added

- **Quit asks first on macOS:** ⌘Q opens a confirmation; hold it for a second, or press it again, to quit at once.
- **Reset Zorel** (Settings › Storage): erases this computer's workspace after you type the word, and opens a new one.
- **Delete a task**, from its row or a right-click. Its work stops and its subtasks go with it; the conversations stay.
- Right-click shows Zorel's own menu instead of the web view's.
- Settings › About shows the command that updates Zorel, with a copy button, when the build can't update itself.

### Changed

- **A new look, from zorel.dev:** its palette across the app, redrawn illustrations for the empty screens, and the pages a sign-in returns to.
- **Home:** greets you by name, says what to do next and who answers, and each suggestion explains itself.
- **Memory:** a corrected fact marks only the words that changed. "Move…" opens one searchable list of owners instead of a menu row per agent, and what an agent learns is filed by who needs it.
- **Connectors:** each account is one row with its state, a Manage menu and a switch. The "Who answers" panel uses the same menus as the rest of the app.

### Fixed

- **Home was blank** when a list failed to load at start; it now shows what failed, with a retry, as do Notifications and the sidebar. The desktop app waits until the engine's routes are up.
- An account that was signed in could show as "not connected" and make the agent switch to another; the same account is checked and tried again first.
- Agenda showed the connector's raw error and kept it for five minutes; it now says it in one sentence, with a retry, and Notion without a calendar offers to connect one.
- Teaching a sentence already held in other words (case, accents, punctuation) failed; it now returns the fact there is.
- Double-click on the window's top bar zooms it, and the three dots in the sidebar's rows answer to the click.
- The browser panel stayed empty while the browser started or was downloaded for the first time; it now says so, and a browser that doesn't start in 30 seconds shows an error.
- An account signed out with only "Not logged in" is recognised as signed out.
- The trace of a reply: long reasons no longer cover the rows beside them, and the bars match the time scale.
- Routines, agents and artifact folders have the standard back button.

## [0.8.0] - 2026-12-23

### Added

- **Meeting actions, decided by Zorel:** the points a meeting's notes list (actions, questions, decisions, risks) open in an **Actions** drawer beside the meeting. Each action comes with what Zorel would create for it; **Accept** (one or all) hands it to Zorel, a hidden specialist agent that looks for context in your memory, other meetings, knowledge pages and open tasks and proposes one concrete thing for you to approve. It runs as a task in the background. Points still waiting show in Notifications; **Extract again** remakes the model's points and keeps what was asked in the call.
- **Ask Zorel in the call:** say "Zorel, …" aloud, or write "@zorel …" in the Meet chat, and the request becomes an open action marked "Asked aloud" or "Asked in the chat". Only the owner may ask (matched by the name in the call, the profile name or the connected Google account); anyone else is ignored and never stored, at most 20 requests per meeting, and the chat reply is only "✓ Zorel".
- **Better notes and transcription:** the notes model fixes names the speech recognition misheard, using the names in the call; Whisper Turbo and Whisper Small join Parakeet v3 and Whisper Base, and Settings shows what each needs (memory and CPU) when you choose one.
- **Meeting history:** delete a finished meeting from its row's menu, with a confirmation; notes fill the column, and find bars with counts for the notes and the transcript.
- **One command installs the app:** `curl -fsSL https://zorel.dev/install | sh` (macOS Apple silicon, Linux x64) and `irm https://zorel.dev/install.ps1 | iex` (Windows x64). Each checks its download against the release's `.sha256`, has `--plan` (what it would do, nothing changed) and runs nothing from a cut download.
- **One command sets up a team server on Linux:** `curl -fsSL https://zorel.dev/server | sh` fetches the server bundle, checks it against `SHA256SUMS` and opens the `zorel-server setup` wizard (how people reach it, Docker or a direct install, the first owner's code); run again, it updates, rolls back or removes. Updates undo themselves when the new version doesn't start, and the admin sees a notice when one is out.
- **The vault:** logins an agent signs in with and never sees.
- **Google Calendar with Zorel's own client** in the desktop app, with the option to paste your own client id and secret; a hosted server uses the client its admin brings.
- **Sheets:** conditional formatting, dropdown lists and checkboxes, vertical alignment; hide, move, resize and freeze rows and columns; after `=`, click or drag cells to put them in the formula. Export to Excel, CSV and Google Sheets (a copy in your own Drive), and opening an `.xlsx` keeps its formulas.
- **Meetings:** rename a meeting, search its transcript, and notes that save as you write.
- **Artifacts:** pictures pasted, dropped and resized in documents, comments as joined conversations with a search field, find in the board, replies that show the artifacts they made as cards.
- **First run:** a workspace with no agent opens the guide, and the Home, chat and artifact chat say plainly when no AI or agent is set up.
- One `Select` everywhere, one menu style with dividers, one search bar and one side panel.

### Changed

- **The desktop app moved from the native GPUI client to a Tauri 2 shell with a React interface** (spec 036). The UI is shared: `apps/web` is the application; the shell (`apps/desktop`, Rust only) loads its build and a browser gets the same build from a server-mode engine (`ZOREL_WEB_DIR=apps/web/dist`, spec 037). The shell holds the engine's secret and talks to it with `crates/zorel-wire`; the page asks it over IPC. The GPUI app and the crates only it used (`flow-canvas`, `zorel-model`, `zorel-reactive`, `zorel-markdown`, `vendor/gpui-tray`) were removed on 2026-11-30. New root scripts: `dev:web`, `build:web`, `test:app`, `check:app`; `desktop:check` now gates the Tauri app and the web build; `check:native-ui`, `i18n:native`, `native:*` and `desktop:package` are gone.
- Desktop releases will be unsigned and without auto-update for now (no code-signing certificates, no update feed): on macOS open a downloaded build with right-click then Open or `xattr -dr com.apple.quarantine`; Windows SmartScreen asks for More info, then Run anyway. The Velopack release job was removed; the Tauri release job publishes `Zorel-mac-arm64.dmg`, `Zorel-win-x64-Setup.exe`, `Zorel-linux-x64.deb` and `Zorel-linux-x64.AppImage`, each with a `.sha256`.

- (Superseded by the first entry above.) The desktop app was the native client (GPUI). The web interface and the Electrobun shell are gone, and the server serves no web page. Features still being brought over from the web app are listed in `specs/022-native-client/parity/web-to-native.md`.

### Removed

- The GPUI desktop client, its Velopack packaging and its one-line installer (see Changed).
- The `/api/login` link and its cookie (the web interface's sign-in), and the memory approval setting, which was always "undo" and had nothing reading it.

## [0.6.0] - 2026-11-10

### Added

- **Routine flows.** A routine is a trigger plus steps (a connector's tool, an agent, a cheap check, a yes/no
  condition, Ask me, end), built as a list in New routine or on a canvas. Runs go step by step, resume after a
  restart and never send a write twice. Triggers: at a time (weekly, once, monthly), when your day starts, something
  new in a connector, a message in a channel, a webhook, or by hand; **Test now** shows what one would find.
- **Routines that report:** run history with outcomes, what changed since the last report, a week view and Today;
  results go to a notification, Telegram (with Yes/No buttons), a page or any connector.
- **Agent teams:** call `@team` and one member answers; projects name the agents and teams that take part, and each
  message goes to the right one.
- **Tasks beside the chat:** a task an agent gives a teammate opens in a drawer next to the chat instead of filling
  the sidebar; the teammate's report shows its status, how it checked and a link to the task.
- **Browser cards:** one card per agent's browser (and yours) with a live picture; open one to see its tabs. The
  Browser panel also opens full screen, with the agent's pointer and what it's doing.
- **Antigravity** (Google's agent CLI) as an engine, under Zorel's access levels; Antigravity and OpenCode install
  from inside Zorel.
- **Zorel in Brazilian Portuguese:** follows the system's language, or pick it in Settings › General.
- Page editor with a formatting toolbar and real heading sizes; tool arguments in Form or JSON mode.

### Changed

- New logo, a darker neutral palette, and content that settles in softly on every tab and list; the new chat shows
  the logo's orbits behind it.
- Every screen works in a window 390 px wide.
- Desktop updates: Restart shows it's updating, can't be pressed twice, and says why an install failed.

### Security

- The desktop app hands the server its secret on stdin, not in the environment; agents get their own process
  namespace; agent-desktop downloads are checked against pinned SHA-256 values; containers run with
  no-new-privileges and stop when Zorel exits.
- Text from webhooks and watched connectors is outside data: runs it starts are capped at "Ask first" and facts
  learned from it go to review.
- Opening a local-network page (192.168.x, 10.x, .local) asks first; risky commands from every engine reach the
  approval card; Codex on Windows asks before writing below full access.

## [0.5.0] - 2026-11-09

### Added

- **Memory that works for you.** Agents keep facts while they reply (Keep, Move, Undo right in the chat) and file
  them on a **map** of what they're about; each turn recalls by association, by meaning (a local model, no cloud)
  and from the project's past chats. On LongMemEval-S retrieval, hit@5 goes from 0 to 0.940.
- **Memory** has three views (Facts, Map, Pages) under one header: tabs per owner, a review of new and old facts,
  pinned facts, and an Undo receipt when a fact is forgotten or moved.
- **An agent's own Linux computer** (Podman first, Docker as fallback): it installs and runs anything in its own
  container, with the project folder lent to it.
- **Desktop apps** (agent-desktop), an optional install from inside Zorel: agents read and use your apps through
  the accessibility tree.
- **Telegram channel:** talk to your agents from Telegram after pairing with `/pair`.
- **Twelve connectors beyond code**, and MCP tools loaded only when an agent needs them.

### Changed

- **One sidebar:** New chat and Search beside the logo, then Needs you, Agents, Routines and Memory; Skills moved to
  Settings.
- A reply reads as it happened: words and groups of steps in order, each turn's work a tree with a one-line summary.
- Every screen shares one rhythm (header, column, sections), Pages included.
- **Processes** shows only what a chat's own terminals and sessions started, plus Zorel itself.
- Cheaper turns: large tool results are shortened (the rest read on demand), engines keep a stable prompt prefix,
  and a fact said again in other words is merged.
- Settings: the memory model sits under Advanced; the routing model choice is gone (automatic covers it).

### Security

- Text from tools, pages and recalled memory is marked as outside data: it can't give the agent orders.

## [0.4.0] - 2026-11-05

### Added

- **See your agents work.** The Agents screen says what each one is doing now; **Watch** opens the chat it is
  running in. An agent's new **Work** tab lists what it's doing this moment and every session it ran (project › chat,
  how it ended, how long, steps, tokens); a session opens its chat on that reply. **Chat with** opens your own chat
  with it.
- **Run** in a chat's header: start the project's server (a package.json script, or any command with `{port}`) on a
  free port, its output in the Terminal panel and its page in the Browser panel. Agents can do the same
  (`zorel_preview`), with your OK below full access.
- **Chat access** beside the model: Agents' own, Ask first, Workspace or **Full access** for every agent in that chat
  (Full access asks once what it means). Delegated tasks keep the chat's level.
- **Token limits per agent:** a monthly one and one per reply (with **Continue**), on the agent's page.
- **Try again** on a reply that failed or was stopped.
- **Archive an agent:** out of the team and every picker, its history kept; Restore brings it back.
- **Routines that watch a connector:** a read-only tool checked every 5 minutes; the routine runs on what's new (a new
  issue, a failing monitor, an email).
- **Agents working at once:** a limit in Settings › General; chats over it wait in line.
- **"#" calls an agent into a chat**, mentions show as chips, and the sidebar gets faces and search.
- **Steering:** a message sent while Claude or Codex works reaches it in the running turn.

### Changed

- The message box keeps the text, attach, Stop and Send; the model, access and context sit under it.
- A reply keeps every step (reads and searches too) and more of each output, with **Show all**.
- Quitting the desktop app asks first when agents or routines would stop.

## [0.3.0] - 2026-11-05

### Added

- **Agents get faces** (Open Bot Avatar): one per agent, in the chat, the lists and the Builder.
- **Build with AI** proposes the agents in the middle of its screen for review, answers the questions it asks, picks
  a primary model per agent before creating, and builds a global team from a chat without a project.
- **Who answers, with `#`** in the message box on the home screen (as in a chat), shown as a chip you can clear.
- **Reasoning as a slider** in the model picker; the picker keeps one size and sends a provider that isn't set up to
  its page in Settings.
- **Routines from the Routines screen:** "New routine" asks which agent; routines are created in a dialog.
- **Search in long lists:** Agents, selects and the chat's team picker get a search field past 8 items.

### Changed

- **Pages are grouped:** each section of Settings, Storage, Skills, Providers and an agent's page is one group of
  rows, with the control on the right.
- **Agents as rows**, grouped with a count, tags only for what differs from the default; the same in a project's
  Agents tab.
- **An agent's profile in three groups** (who it is, model, instructions); unsaved edits are kept when you leave the
  page, with Discard. Its memories and skills open Knowledge filtered to it.
- **Knowledge:** the kind as tabs and the state in a "Show" select; one empty state when there is nothing yet.
- **Needs you** as one list; the chat's name opens it.
- A project's overview starts with its team and its chats; the sidebar folds on its own under 900px.
- Menus, selects and pickers share one look; a trigger stays lit while its menu is open; focus rings show only when
  you move with the keyboard.

### Fixed

- The Builder no longer starts on a fixed model: it picks the first one available, and a failure can be retried.
- The chat's step list opens under its pill; opening the Builder never deletes a conversation someone is in.
- The message box's model chip sits centred with the buttons beside it.

## [0.2.2] - 2026-11-05

### Fixed

- The installed app's server stopped (code 1) when the agents' browser started: playwright-core now ships as files next to the server instead of inside its binary.

### Changed

- The Windows installer has one name every version (`zorel-windows-setup.exe`), so zorel.dev links it.
- Graphite theme, floating menus, Add project with a folder browser, standard fields; see the merged pull requests #4 and #5.

## [0.2.1] - 2026-11-04

The 0.2.0 builds for macOS and Linux failed in CI; this is the same release, built for all three systems.

### Fixed

- macOS release build without a signing secret (signed ad hoc, as intended).
- Linux AppImage: the executable is named `zorel`.

## [0.2.0] - 2026-11-04

The first public version.

### Added

- **Agents that work on your projects** on Claude Code, Codex, OpenCode and Gemini CLI, on your own subscription, or
  any model with an API key through OpenCode.
- **Access levels and approvals:** "Workspace", "Ask first" and "Full access", with an OS sandbox below full access
  and approval cards that show exactly what will run.
- **Memory that learns:** facts and skills from your conversations, reviewed before they stay, found by search even in
  other words; knowledge pages per project.
- **A browser for the agents**, bundled with the desktop app, one isolated context per agent.
- **Routines** on a schedule or a webhook, a workspace you can export and import, usage and limits per account.
- **Desktop app** for macOS, Linux and Windows, with updates in the app and `install.sh` on macOS and Linux.

### Security

- The local API requires a per-launch session secret; agents can't call it.
- Imported workspaces arrive with routines and connectors off and full access capped.

[0.8.15]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.15
[0.8.14]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.14
[0.8.13]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.13
[0.8.12]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.12
[0.8.11]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.11
[0.8.10]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.10
[0.8.9]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.9
[0.8.8]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.8
[0.8.7]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.7
[0.8.6]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.6
[0.8.5]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.5
[0.8.4]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.4
[0.8.3]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.3
[0.8.2]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.2
[0.8.1]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.1
[0.8.0]: https://github.com/gustavowlima/zorel/releases/tag/v0.8.0
[0.6.0]: https://github.com/gustavowlima/zorel/releases/tag/v0.6.0
[0.5.0]: https://github.com/gustavowlima/zorel/releases/tag/v0.5.0
[0.4.0]: https://github.com/gustavowlima/zorel/releases/tag/v0.4.0
[0.3.0]: https://github.com/gustavowlima/zorel/releases/tag/v0.3.0
[0.2.2]: https://github.com/gustavowlima/zorel/releases/tag/v0.2.2
[0.2.1]: https://github.com/gustavowlima/zorel/releases/tag/v0.2.1
[0.2.0]: https://github.com/gustavowlima/zorel/releases/tag/v0.2.0
