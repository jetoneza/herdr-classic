"""Read the latest reported context usage for uniquely identified local Codex threads."""
import json
import os
from pathlib import Path
import sqlite3
import sys


def usage(path):
    # Search recent complete records backwards. Bound I/O when an agent has a
    # large tool response or hasn't reported token usage yet.
    with open(path, "rb") as stream:
        end = stream.seek(0, 2)
        start = max(0, end - 2 * 1024 * 1024)
        tail = b""
        while end > start:
            pos = max(start, end - 65536)
            stream.seek(pos)
            chunks = (stream.read(end - pos) + tail).split(b"\n")
            tail = chunks.pop(0) if pos else b""
            for line in reversed(chunks):
                if b'"token_count"' not in line:
                    continue
                try:
                    event = json.loads(line)
                except (ValueError, UnicodeError):
                    continue
                data = event.get("payload")
                if event.get("type") != "event_msg" or not isinstance(data, dict) or data.get("type") != "token_count":
                    continue
                info = data.get("info") or {}
                tokens = (info.get("last_token_usage") or {}).get("total_tokens")
                capacity = info.get("model_context_window")
                if isinstance(tokens, int) and tokens >= 0 and isinstance(capacity, int) and capacity > 0:
                    return min(100, round(100 * tokens / capacity))
            end = pos


def readings(agents):
    home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
    result = {}
    with sqlite3.connect((home / "state_5.sqlite").resolve().as_uri() + "?mode=ro", uri=True, timeout=1) as db:
        for address, cwd, name in agents:
            rows = db.execute(
                "SELECT rollout_path FROM threads WHERE cwd = ? AND name = ? "
                "AND archived = 0 AND source IN ('cli', 'vscode') LIMIT 2", (cwd, name)
            ).fetchall()
            if len(rows) == 1:
                try:
                    result[address] = usage(rows[0][0])
                except OSError:
                    pass
    return result


if __name__ == "__main__":
    print(json.dumps(readings(json.loads(sys.argv[1]))))
