import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, exec, agents, terminals, panes, focused, spaces, run, setAgentOrder } from "herdr";
import Spaces from "./spaces.js";
import { WeeklyLimits, harnessColor } from "./weekly.js";

// Drops what an agent puts before its title: a status glyph or spinner and the separator
// after it ("✦  Working", "⠋ - Thinking"), and Codex's blinking "[ ! ] " / "[ . ] " mark.
// Stops at an opening bracket or quote, so a title that starts with one ("[web] login") keeps it,
// and at an emoji ("🔴 login", "❤️ deploy"), except for known status marks.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
function remainingLevel(percent) {
  if (percent >= 75) return { label: "Healthy", color: "#A6E3A1" };
  if (percent >= 60) return { label: "Warning", color: "#F9CE71" };
  if (percent >= 50) return { label: "Danger", color: "#FF9657" };
  return { label: "Critical", color: "#FF6474" };
}

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
// A kept sub-agent (one with a pane) is in agents() too: it keeps its own status, done included.
const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

export default class SpaceAgentTree extends Spaces {
  init(_props, cx) {
    super.init(_props, cx);
    this.weekly = new WeeklyLimits(cx);
    this.foldedAgents = new Set();
    this.usage = {};
    this.usageRequests = [];
    this.fetchingUsage = false;
    cx.timer.after(100, cx => this.refreshUsage(cx));
    cx.timer.every(5000, cx => this.refreshUsage(cx));
    // Each agent's last state and when it changed (ms), kept across restarts.
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    try { this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]"); } catch { this.pendingPins = []; }
    if (!Array.isArray(this.pendingPins)) this.pendingPins = [];
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    cx.timer.every(30000, (cx) => cx.notify());
  }

  refreshUsage(cx) {
    if (this.fetchingUsage || !this.usageRequests.length) return;
    const requests = this.usageRequests;
    this.fetchingUsage = true;
    cx.spawn(async cx => {
      let values = {};
      try {
        const result = await exec("/usr/bin/python3", [
          appHome() + "/mods/agents-context/usage.py", JSON.stringify(requests),
        ], { timeout: 4000 });
        if (result.code === 0) values = JSON.parse(result.stdout);
      } catch (_) {
        // Missing or unavailable telemetry is displayed as an empty track.
      } finally {
        this.fetchingUsage = false;
      }
      this.usage = Object.fromEntries(requests.map(([address, cwd, name]) =>
        [address, { cwd, name, value: values[address] }]));
      cx.notify();
    });
  }

  meter(t, address, rail = false) {
    const used = this.contextValues.get(address);
    const known = Number.isFinite(used);
    const value = known ? 100 - used : null;
    const level = known ? remainingLevel(value) : null;
    const color = level?.color ?? "#89B4FA";
    const hint = level ? `Context left: ${value}% (${level.label})` : "Context remaining unavailable";
    const track = div().flex_1().min_w(0).h(rail ? 3 : 4).rounded(2).bg(known ? t.input : color)
      .when(known && value > 0, el => el.child(div().w(`${value}%`)
        .h_full().rounded(2).bg(color)));
    return h_flex().id(`context-${address}`).w(rail ? 30 : "100%").flex_none().gap(6).items_center().tooltip(hint)
      .child(track)
      .when(!rail, el => el.child(div().w(27).flex_none().text_right().text_size(10).text_color(color)
        .child(known ? `${value}%` : "—")));
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(children, addr, lead = []) {
    const kids = children.get(addr) ?? [];
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(children, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  subRow(t, s, shown, indent) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const on = k.address === shown;
    return v_flex()
      .id(`sub-${k.address}`)
      .ml(indent - 8).pl(24)
      .pr(8)
      .rounded(8)
      // Without a context bar the row keeps only its name line.
      .h(this.noMeter?.has(k.address) ? 28 : 40)
      .when(this.noMeter?.has(k.address), el => el.justify_center())
      .flex_none()
      .text_size(12.5)
      .when(on, el => el.bg(t.selected))
      .when(!on, el => el.hover(s => s.bg(t.hover)))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .child(h_flex().w_full().h(23).items_center().gap(0)
        .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
          .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
          .when(l === "└" || l === "├", el => el.border_b(1.5).rounded_bl(6))))
        .child(this.harnessArt(t, k, st).mr(8))
        .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
        .when(st === "blocked", el => el.child(this.blockedLabel(t))))
      .when(!this.noMeter?.has(k.address), el => el.child(div().w_full().pl(s.lines.length * 13 + 22).child(this.meter(t, k.address))));
  }

  harnessArt(t, agent, status) {
    const program = agent.program;
    const name = program?.name || agent.app || agent.report?.app || "Agent";
    const key = agent.app || agent.report?.app || program?.key;
    const mark = { codex: "mods/agents-context/codex-mark.svg", claude: "icons/claude.svg", "claude-code": "icons/claude.svg" }[key];
    const icon = !mark && program?.icon && !program.tint
      ? image(program.icon).w(14).h(14)
      : svg(mark || program?.icon || "icons/agent.svg").size(14).text_color(harnessColor(agent, t));
    return h_flex().id(`harness-${agent.address}`).size(14).flex_none()
      .items_center().justify_center().tooltip(status ? `${name} · ${status}` : name)
      .child(icon);
  }

  blockedLabel(t) {
    return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26")
      .text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
  }

  agentRows(t, collapsed, spaceRows) {
    const list = agents();
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    const paneByAddress = new Map(panes().map(p => [p.terminal, p]));
    const agentByAddress = new Map(list.map(a => [a.address, a]));
    this.contextValues = new Map();
    this.usageRequests = [];
    // Claude agents show no context bar: the account limits in the footer are what matter there.
    this.noMeter = new Set();
    for (const term of all) {
      const agent = agentByAddress.get(term.address);
      if (term.state !== "live") continue;
      const report = term.report || {};
      if (/^claude/.test(agent?.app ?? report.app ?? term.program?.key ?? "")) {
        this.noMeter.add(term.address);
        continue;
      }
      const reported = report.context_window?.used_percentage;
      if (Number.isFinite(reported) && reported >= 0 && reported <= 100) {
        this.contextValues.set(term.address, Math.round(reported));
        continue;
      }
      if (term.address.includes("/") || (agent?.app ?? report.app ?? term.program?.key) !== "codex") continue;
      const cwd = term.foreground?.cwd || paneByAddress.get(term.address)?.cwd || term.cwd;
      const title = clean(agent?.title || term.title);
      const split = title.lastIndexOf(" | ");
      const last = this.usage[term.address];
      let name = split > 0 ? title.slice(0, split) : title;
      // Codex temporarily prefixes or replaces the title during approval prompts.
      if (agent?.status === "blocked" && /^Action Required\b/i.test(name)) {
        name = name.replace(/^Action Required(?:\s*[|:·—-]\s*|$)/i, "");
        if (!name && last?.cwd === cwd) name = last.name;
      }
      if (!cwd || !name || name === cwd.split("/").pop()) continue;
      this.usageRequests.push([term.address, cwd, name]);
      if (last?.cwd === cwd && last.name === name) this.contextValues.set(term.address, last.value);
    }
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now);
    // Agents with panes belong to their own space. Other live descendants
    // follow their nearest pane agent, even when a parent lives elsewhere.
    const children = new Map();
    for (const term of all) {
      if (!term.parent || term.state !== "live" || agentByAddress.has(term.address)) continue;
      if (!children.has(term.parent)) children.set(term.parent, []);
      children.get(term.parent).push(term);
    }
    const members = new Map();
    const tabCounts = new Map();
    for (const a of list) {
      if (!members.has(a.space)) members.set(a.space, []);
      members.get(a.space).push(a);
      tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    }
    for (const group of members.values()) group.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    const order = spaceRows.flatMap(r => (members.get(r.w.id) ?? []).map(a => a.address));
    setAgentOrder(order);
    const positions = new Map(order.map((address, i) => [address, i + 1]));

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.foldedAgents.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.foldedAgents.add(a.address) : this.foldedAgents.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    const leads = leadPanes(panes());
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    const labels = new Map(list.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space}\u0000`] > 1) detail.set(a.address, label(a));
    }

    const row = (a, indent, subs) => {
      const more = detail.get(a.address);
      if (collapsed) {
        // Rail cell: a centered tile of the same height for every agent, the shortcut
        // number beside the harness mark, and the context bar (if any) under both.
        const on = a.focused;
        return h_flex().flex_none().w_full().justify_center().child(v_flex()
          .id(`ag-${a.address}`)
          .w(52).h(36)
          .flex_none()
          .rounded(8)
          .items_center()
          .justify_center()
          .gap(5)
          .when(on, (el) => el.bg(t.selected))
          .when(!on, el => el.hover(s => s.bg(t.hover)))
          .cursor_pointer()
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .child(h_flex().items_center().justify_center().gap(5)
            .child(div().text_size(11).font_semibold().text_color(on ? t.foreground : t.dim)
              .child(String(positions.get(a.address))))
            .child(this.harnessArt(t, a, a.status)))
          .when(!this.noMeter?.has(a.address), el => el.child(this.meter(t, a.address, true))));
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to top of space")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      const name = more || a.program?.name || label(a) || a.address;
      return v_flex()
        .id(`ag-${a.address}`)
        .ml(indent - 8).pl(8).pr(8).mr(2)
        // Without a context bar the row keeps only its name line.
        .h(this.noMeter?.has(a.address) ? 30 : 45)
        .when(this.noMeter?.has(a.address), el => el.justify_center())
        .flex_none()
        .rounded(8)
        .when(a.focused, (el) => el.bg(t.selected))
        .cursor_pointer()
        .when(!a.focused, el => el.hover(s => s.bg(t.hover)))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .child(h_flex().w_full().h(26).items_center().gap(9)
          .child(this.harnessArt(t, a, a.status))
          .child(div().flex_1().min_w(0).truncate().text_color(idle ? t.muted : t.foreground).child(name))
          .when(subs.length > 0, el => el.child(fold(a, subs)))
          .when(this.hovered === a.address, el => el.child(pin))
          .when(this.hovered !== a.address && Boolean(when), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
          .when(a.status === "blocked", el => el.child(this.blockedLabel(t))))
        .when(!this.noMeter?.has(a.address), el => el.child(div().w_full().pl(23).child(this.meter(t, a.address))));
    };

    return ({ w, tree }, folded) => {
      const indent = tree ? 56 : 32;
      const rows = [];
      let count = 0;
      for (const a of members.get(w.id) ?? []) {
        const subs = this.tree(children, a.address);
        count += 1 + subs.length;
        if (folded) continue;
        rows.push(row(a, indent, subs));
        if (!collapsed && !this.foldedAgents.has(a.address)) {
          rows.push(...subs.map(s => this.subRow(t, s, shown, indent)));
        }
      }
      return { count, rows };
    };
  }
}
