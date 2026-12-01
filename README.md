# Herdr Classic

A layout for the [Herdr app](https://herdr.dev) that looks like the old terminal herdr: a flat Catppuccin Mocha surface, monospace everywhere, text tabs with a solid blue active tab, and square pane borders. It keeps a full agent sidebar (agent tree, harness icons, context meters, Claude/Codex usage limits) and adds a tmux option to the `+` menu.

![Herdr Classic](preview.png)

See [RECIPE.md](RECIPE.md) for exactly what it looks like, how it behaves and how it's built.

## Install

Ask your agent in Herdr to add this layout (it follows the steps in Herdr's `AGENTS.md`), or copy the files by hand:

```sh
git clone <this repo> herdr-classic
cd herdr-classic
H=~/.config/herdr-app
cp -n layouts/herdr-classic.json "$H/layouts/"
cp -n themes/alacritty-mocha.json "$H/themes/"
cp -Rn mods/classic-tabs mods/classic-new-menu mods/agents-context "$H/mods/"
for m in classic-tabs classic-new-menu agents-context; do herdr-app check "$H/mods/$m"; done
herdr-app do layout.switch '{"name":"herdr-classic"}'
```

`cp -n` never overwrites: if you already have a mod or layout with one of these names, rename the new one (folder, `mod` names in the layout, and `mods/<name>/` paths inside the mod).

`ctrl-shift-l` switches back to your previous layout.

### Requirements

- [MesloLGMDZ Nerd Font Mono](https://www.nerdfonts.com/font-downloads) for the monospace UI.
- `tmux` for the tmux menu option (and `neofetch`, which runs in a new `genesis` session).
- `/usr/bin/python3` for the usage meters (ships with macOS).

### Claude usage limits

The Claude Session/Weekly bars read a cache that Claude Code's status line writes. In `~/.claude/settings.json`:

```json
{
  "statusLine": {
    "type": "command",
    "command": "/usr/bin/python3 ~/.config/herdr-app/mods/agents-context/weekly.py --claude-status"
  }
}
```

Codex limits and context meters need no setup.

## What the mods touch

- `agents-context` runs its own Python helpers, which read Codex's local state read-only (`~/.codex`), and runs `git` in your space folders. No network access.
- `classic-new-menu` runs `tmux` (and `neofetch` when it creates `genesis`).
