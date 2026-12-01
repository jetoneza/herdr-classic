// 5-hour session and weekly account meters per harness represented in the live Agents list.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, terminals, checking, exec, appHome } from "herdr";

// The harness mark the collapsed footer shows in place of its name.
const MARKS = { codex: "mods/agents-context/codex-mark.svg", claude: "icons/claude.svg" };

const HARNESS_COLORS = {
  codex: "#89B4FA",
  claude: "#F5A477",
  gemini: "#B4A0F8",
  copilot: "#83D3BC",
  cursor: "#C7CFDF",
  opencode: "#DAC7AE",
  pi: "#EA9ABB",
};

function keyOf(agent) {
  const key = (agent.app || agent.report?.app || agent.program?.key || "").toLowerCase();
  return key === "claude-code" ? "claude" : key;
}

export function harnessColor(agent, t) {
  const key = keyOf(agent);
  if (!key) return t.muted;
  if (Object.hasOwn(HARNESS_COLORS, key)) return HARNESS_COLORS[key];
  const accents = [t.ansi4, t.ansi3, t.ansi5, t.ansi6, t.ansi2, t.ansi1];
  let hash = 0;
  for (const ch of key) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0;
  return accents[hash % accents.length] ?? t.muted;
}

function remaining(reading) {
  if (!reading || !Number.isFinite(reading.used) || reading.used < 0 || reading.used > 100 ||
      !Number.isFinite(reading.reset) || reading.reset <= Date.now() / 1000) return null;
  return Math.round(100 - reading.used);
}

export class WeeklyLimits {
  constructor(cx) {
    this.local = {};
    this.loading = false;
    if (checking()) return;
    cx.timer.after(100, cx => this.refresh(cx));
    cx.timer.every(10000, cx => this.refresh(cx));
  }

  refresh(cx) {
    if (this.loading) return;
    const names = [...new Set(agents().filter(a => !a.address.includes("/")).map(keyOf))]
      .filter(key => key === "codex" || key === "claude");
    if (!names.length) {
      this.local = {};
      return;
    }
    this.loading = true;
    cx.spawn(async cx => {
      try {
        const result = await exec("/usr/bin/python3",
          [appHome() + "/mods/agents-context/weekly.py", ...names], { timeout: 5000 });
        this.local = result.code === 0 ? JSON.parse(result.stdout) : {};
      } catch (_) {
        this.local = {};
      } finally {
        this.loading = false;
      }
      cx.notify();
    });
  }

  rows(t, collapsed) {
    const reports = new Map(terminals().map(term => [term.address, term.report]));
    const harnesses = new Map();
    for (const agent of agents()) {
      const key = keyOf(agent);
      if (!key) continue;
      const limits = reports.get(agent.address)?.rate_limits;
      const local = !agent.address.includes("/") ? this.local[key] : null;
      const read = (slot, name) => remaining({ used: limits?.[slot]?.used_percentage, reset: limits?.[slot]?.resets_at })
        ?? remaining(local?.[name]);
      const session = read("five_hour", "session"), weekly = read("seven_day", "weekly");
      if (session === null && weekly === null) continue;
      const name = key === "claude" ? "Claude" : key === "codex" ? "Codex" : agent.program?.name || key;
      const known = harnesses.get(key);
      harnesses.set(key, { name, color: harnessColor(agent, t),
        session: session ?? known?.session ?? null, weekly: weekly ?? known?.weekly ?? null });
    }
    if (!harnesses.size) return [];
    const bar = (key, kind, value, color, collapsed, harness) => {
      const label = value === null ? "—" : String(value) + "% left";
      const tip = harness + " " + (kind === "session" ? "5-hour session" : "weekly") + " limit · " +
        (value === null ? "not reported yet" : label);
      const track = div().w_full().h(collapsed ? 3 : 4).rounded(2).bg(t.input)
        .when(value > 0, el => el.child(div().w(String(value) + "%").h_full().rounded(2).bg(color)));
      // Rail: a short letter and the number over a narrow bar, all centered.
      if (collapsed) return v_flex().id(kind + "-" + key).w(40).flex_none().gap(3).items_center().tooltip(tip)
        .child(h_flex().w_full().items_center().justify_between().text_size(9.5)
          .child(div().text_color(t.dim).child(kind === "session" ? "S" : "W"))
          .child(div().text_color(t.foreground).child(value === null ? "—" : String(value))))
        .child(track);
      return v_flex().id(kind + "-" + key).w_full().flex_none().gap(3).tooltip(tip)
        .child(h_flex().w_full().items_center().justify_between().text_size(10)
          .child(div().text_color(t.dim).child(kind === "session" ? "Session" : "Weekly"))
          .child(div().flex_none().text_color(t.foreground).child(label)))
        .child(track);
    };
    const heading = (key, name, color) => collapsed
      ? h_flex().id("limits-mark-" + key).size(14).flex_none().items_center().justify_center().tooltip(name + " usage limits")
        .child(svg(MARKS[key] ?? "icons/agent.svg").size(14).text_color(color))
      : div().truncate().text_size(11).text_color(t.muted).child(name);
    const rows = [...harnesses].sort(([a], [b]) => a.localeCompare(b)).map(([key, { name, color, session, weekly }]) =>
      v_flex().id("limits-" + key).w_full().flex_none().gap(collapsed ? 6 : 4).when(collapsed, el => el.items_center())
        .child(heading(key, name, color))
        // Only Claude shows its 5-hour session window here.
        .when(key === "claude", el => el.child(bar(key, "session", session, color, collapsed, name)))
        .child(bar(key, "weekly", weekly, color, collapsed, name)));
    return [v_flex().w_full().flex_none().border_t(1).border_color(t.border)
      .px(collapsed ? 0 : 14).py(collapsed ? 10 : 8).gap(collapsed ? 12 : 8)
      .when(collapsed, el => el.items_center())
      .when(!collapsed, el => el.child(div().text_size(11).text_color(t.dim).child("Usage limits")))
      .children(rows)];
  }
}
