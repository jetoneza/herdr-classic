"""Read 5-hour session and weekly account limits for the Herdr Spaces footer."""
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import time

# The Herdr home this script was run from (absolute, not resolved: the mod folder
# may be a symlink into a repo, and the cache belongs to Herdr, not the repo).
CLAUDE_CACHE = Path(os.path.abspath(__file__)).parents[2] / "data/agents-context/claude-weekly.json"


def reading(used, reset):
    if type(used) not in (int, float) or not 0 <= used <= 100:
        return None
    if type(reset) not in (int, float) or not time.time() < reset < float("inf"):
        return None
    return {"used": used, "reset": reset}


def capture_claude(data, path=CLAUDE_CACHE):
    limits = data.get("rate_limits") or {}
    value = {}
    for slot, name in (("seven_day", "weekly"), ("five_hour", "session")):
        window = limits.get(slot) or {}
        reading_ = reading(window.get("used_percentage"), window.get("resets_at"))
        if reading_ is not None:
            value[name] = reading_
    if not value:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as tmp:
        json.dump(value, tmp)
    os.replace(tmp.name, path)


def latest_codex(path):
    with open(path, "rb") as stream:
        end = stream.seek(0, 2)
        stream.seek(max(0, end - 1024 * 1024))
        lines = stream.read().splitlines()
    for line in reversed(lines):
        if b'"rate_limits"' not in line or b'"token_count"' not in line:
            continue
        try:
            event = json.loads(line)
        except (ValueError, UnicodeError):
            continue
        data = event.get("payload")
        if event.get("type") != "event_msg" or not isinstance(data, dict) or data.get("type") != "token_count":
            continue
        limits = data.get("rate_limits") or {}
        if limits.get("limit_id") not in (None, "codex") or not limits:
            continue
        value = {}
        for slot in ("primary", "secondary"):
            window = limits.get(slot) or {}
            name = {7 * 24 * 60: "weekly", 5 * 60: "session"}.get(window.get("window_minutes"))
            reading_ = name and reading(window.get("used_percent"), window.get("resets_at"))
            if reading_:
                value[name] = reading_
        return event["timestamp"], value or None


def codex_reading():
    home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
    with sqlite3.connect((home / "state_5.sqlite").resolve().as_uri() + "?mode=ro", uri=True, timeout=1) as db:
        paths = db.execute("SELECT rollout_path FROM threads WHERE model_provider = 'openai' "
                           "AND source IN ('cli', 'vscode') ORDER BY updated_at DESC LIMIT 8").fetchall()
    latest = None
    for (path,) in paths:
        try:
            item = latest_codex(path)
        except OSError:
            continue
        if item and (latest is None or item[0] > latest[0]):
            latest = item
    return latest and latest[1]


def readings(names):
    result = {}
    if "codex" in names:
        try:
            result["codex"] = codex_reading()
        except (OSError, sqlite3.Error):
            pass
    if "claude" in names:
        try:
            cache = json.loads(CLAUDE_CACHE.read_text())
            if "used" in cache:  # the older weekly-only cache
                cache = {"weekly": cache}
            result["claude"] = {name: reading((cache.get(name) or {}).get("used"), (cache.get(name) or {}).get("reset"))
                                for name in ("weekly", "session")}
        except (OSError, ValueError):
            pass
    return result


if __name__ == "__main__":
    if sys.argv[1:] == ["--claude-status"]:
        capture_claude(json.load(sys.stdin))
    else:
        print(json.dumps(readings(sys.argv[1:])))
