# Herdr Classic

The Herdr app dressed as the old terminal herdr: one flat Catppuccin Mocha surface, every word in a monospace Nerd Font, tabs as plain text cells with the shown one a solid blue block, and panes framed by square 1px lines that turn blue on focus. The sidebar is a full agent tree: spaces with their agents and sub-agents, harness icons, per-agent context-left meters, and Claude/Codex usage-limit bars at the bottom. The tab bar's `+` menu can open tmux, attaching to the session for the current folder or falling back to a `genesis` session.

![Herdr Classic](preview.png)

## What you see

Left to right, top to bottom:

- **Sidebar**, 268px wide, `#1E1E2E` (the layout overrides `chrome` and `canvas` to the terminal background, so there are no lighter panels):
  - **Brand row** (46px, window drag): the shipped `workspace-chrome` mod. Herdr logo and name, search, sidebar toggle. macOS traffic lights sit at `[12, 16]`.
  - **Agent tree** (fills the rest): the `agents-context` mod. A dim "Spaces" header with `+`. Each space is a row with a colored count badge, its name in 14px semibold and its git branch. Under each space, its agents: harness icon (Claude, Codex, or the program's icon), the tab or agent title, time since its state last changed (`<1m`, `7m`, `2h`), and a red "Needs you" pill when blocked. Codex and other non-Claude agents get a 4px context-left bar under the name, with a percentage. Sub-agents hang under their parent with tree lines and a fold chevron.
  - **Usage limits** (inside the agent tree's bottom edge): "Usage limits", then per harness the remaining percentage as a bar and "N% left". Claude shows Session (5-hour) and Weekly; Codex shows Weekly. Bars are colored per harness (Claude `#F5A477`, Codex `#89B4FA`).
  - **Footer** (69px): `workspace-chrome` with `footer: true`. Settings and Add machine.
- **Work column**:
  - **Tab bar** (30px, window drag), the `classic-tabs` mod, all in the terminal font at 87.5% of its size: tabs as flat cells at least 80px wide, 10px padding, 4px apart. Inactive: `raised` background, `muted` text. Active: `ansi4` (blue) background with `background`-colored text. Unnamed tabs show their number. Then a dim `+`. On the right, the words `files` and `changes`; the open one turns blue and is bracketed (`[files]`).
  - **Panes**: 6px side padding, 4px gaps. A lone pane has no frame. Split panes get square 1px `ansi8` borders, and the focused one turns `ansi4`. No pane header. Terminal padding `[4, 8]`.
  - **Side panel** (hidden until opened, 368px): the shipped Files and Changes panels, square corners.
  - **Status bar** (28px): the shipped `workspace-status` mod.

Fonts: `ui_font` is `MesloLGMDZ Nerd Font Mono`, so every mod, menu and dialog is monospace. Theme: `alacritty-mocha` (Catppuccin Mocha, from `themes/`).

## How it behaves

- **Agent status**: working shows a braille spinner (`⠋⠙⠹…`) in the `working` color on its tab cell; blocked and done show a `●` in their colors; idle shows nothing. On the active (blue) tab the glyph is drawn in the background color. In the sidebar, blocked agents get "Needs you", and each agent shows how long it has been in its state.
- **Tabs**: click selects; double-click renames; drag one onto another to move it; right-click opens the shipped tab menu.
- **`+` menu** (`classic-new-menu`): Terminal (⌘T), **tmux**, "Start an agent" (installed agents, keys 1–9), New space, New worktree…, Open worktree….
- **tmux**: opens a tab named `tmux` in the focused pane's folder, running `tmux-open.sh <folder>` through `zsh -l`. The script attaches to, in order: the session named after the folder (sessionizer style: basename, dots as `_`); a session whose path is that folder (genesis preferred when several share it); the session whose path is the closest parent (home excluded); otherwise `genesis`, creating it in `$HOME` and running `neofetch` in it if it isn't running.
- **files / changes**: toggle the side panel on that view; the choice is remembered per space.
- **Sidebar**: click a space or agent to focus it; spaces drag to reorder; folding a space or machine is remembered. Folding the sidebar narrower than 160px turns it into a rail of icons and numbers.

## Built from

- `layouts/herdr-classic.json`: root `row` with `titlebar: none`, `traffic_lights: [12, 16]`, `theme: alacritty-mocha`, `ui_font`, `colors: { chrome: #1E1E2E, canvas: #1E1E2E }`, `terminal_padding: [4, 8]`. Children: `sidebar` column (`brand` → `workspace-chrome`; `sidebar-lists` → `agents-context`; `sidebar-footer` → `workspace-chrome {footer: true}`) and `work` column (`tabs` → `classic-tabs`; `work-body` row with `main` `{tab: "active"}` and the hidden `panel` stack of `files`/`changes`; `status` → `workspace-status`).
- `mods/classic-tabs`: reads `spaces()`, `layout()`, `window()`, `settings()`, `shared("workspace.panels")`; runs `tab.select`, `tab.rename`, `tab.move`, `layout.select`, `layout.show`, `layout.hide`; opens the shipped `menu` and `classic-new-menu` as popups.
- `mods/classic-new-menu`: a clone of the shipped `new-menu` (0.1.18) plus the tmux row; `tab.new {name, space, folder, argv}`. `tmux-open.sh` is plain bash.
- `mods/agents-context`: a clone of the shipped `agents` (0.1.18) that merges the spaces list in (`spaces.js`), adds harness marks and colors and usage limits (`weekly.js` + `weekly.py`) and Codex context readings (`usage.py`). Calls `setAgentOrder`, `pane.focus`, `terminal.peek`, `terminal.pin`, `space.*`.
- `themes/alacritty-mocha.json`: Catppuccin Mocha background, foreground and 16 ANSI colors.
- Shipped mods used as-is: `workspace-chrome`, `workspace-status`, `files`, `changes`, `menu`, `new-menu`'s icons.

**Runs programs and reads files outside its folder:**

- `agents-context` runs `/usr/bin/python3` on its own `usage.py` (every 5s while Codex agents are open) and `weekly.py` (every 10s). They read Codex's local state read-only (`$CODEX_HOME` or `~/.codex`: `state_5.sqlite` and recent session logs). Claude's limits come from a cache file at `data/agents-context/claude-weekly.json`, written by `weekly.py --claude-status` when Claude Code's `statusLine` points at it. `spaces.js` runs `git` in space folders and watches them for changes. No network access.
- `classic-new-menu` runs `tmux` (through `/bin/zsh -lc`) and, when creating `genesis`, `neofetch`.

## Watch out

- The flat look hard-codes `#1E1E2E` in `colors`. Picking another theme in Settings keeps the sidebar and bars Mocha-colored; change `colors` to that theme's `background` too.
- `ui_font` needs `MesloLGMDZ Nerd Font Mono` installed; without it Herdr falls back to its default fonts.
- The Claude usage bars stay empty until Claude Code's `statusLine` command is `/usr/bin/python3 <herdr home>/mods/agents-context/weekly.py --claude-status`. Codex limits work without setup.
- `tmux-open.sh` assumes the sessionizer naming and a `genesis` home session; `neofetch` missing just prints an error in that session. It adds `/opt/homebrew/bin` and `/usr/local/bin` to `PATH` for Homebrew tmux.
- `send-keys` needs a pane target: `=genesis:` (trailing colon). `=genesis` alone fails with "can't find pane".
- The mods are clones of Herdr 0.1.18 mods; a newer Herdr won't update them.

## Done when

- `herdr-app check` passes for `classic-tabs`, `classic-new-menu` and `agents-context`, and `herdr-app status` shows no errors after `layout.switch {name: "herdr-classic"}`.
- Sidebar, tab bar, panes and status bar all show the same `#1E1E2E` background; text everywhere is monospace.
- The shown tab is a blue block; a working agent's tab shows a spinning braille glyph.
- Splitting a pane draws square gray borders, the focused pane's in blue; a lone pane has none.
- `+` → tmux in a project folder with a matching session attaches to it; in an unmatched folder it attaches to `genesis`, creating it (with neofetch) when no `genesis` exists.
- With Codex running, its Weekly bar shows "N% left"; with the Claude `statusLine` set, Claude's Session and Weekly bars fill in.
