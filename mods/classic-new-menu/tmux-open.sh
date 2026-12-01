#!/bin/bash
# Attach to the tmux session for a directory, else to "genesis".
# A session matches when its name is the folder's sessionizer name
# (basename, dots as underscores) or its path is the folder; failing that,
# the session whose path is the closest parent of the folder (home excluded).
# genesis is created the way .zshrc's tmuxinit does if it isn't running.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
dir="${1:-$PWD}"
dir="$(cd "$dir" 2>/dev/null && pwd -P || echo "$dir")"
home="$(cd "$HOME" && pwd -P)"
name="$(basename "$dir" | tr . _)"

pick() {
  local best="" best_len=0 exact=""
  while IFS='|' read -r s path; do
    path="$(cd "$path" 2>/dev/null && pwd -P || echo "$path")"
    if [[ "$s" == "$name" && "$dir" != "$home" ]]; then echo "$s"; return; fi
    if [[ "$path" == "$dir" ]]; then
      # Several sessions can sit in one folder (home has genesis): prefer genesis.
      [[ -z "$exact" || "$s" == genesis ]] && exact="$s"
    elif [[ "$path" != "$home" && "$dir" == "$path"/* && ${#path} -gt $best_len ]]; then
      best="$s"; best_len=${#path}
    fi
  done < <(tmux list-sessions -F '#{session_name}|#{session_path}' 2>/dev/null)
  if [[ -n "$exact" ]]; then echo "$exact"; elif [[ -n "$best" ]]; then echo "$best"; fi
}

target="$(pick)"
[[ -n "$TMUX_OPEN_DRY_RUN" ]] && { echo "${target:-genesis}"; exit 0; }
if [[ -z "$target" ]]; then
  target=genesis
  if ! tmux has-session -t "=genesis" 2>/dev/null; then
    tmux new-session -d -s genesis -c "$HOME"
    tmux send-keys -t "=genesis:" "neofetch" Enter
  fi
fi
exec tmux attach-session -t "=$target"
