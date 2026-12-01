import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, run, openOverlay, theme, settings, shared, layout, window } from "herdr";

// Old terminal herdr's tab strip: tabs as plain text cells, the shown one a
// solid blue block, "+" after them. Files and Changes stay on the right as words.

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Old herdr named a tab by its position until you renamed it.
const label = (tab) => (tab.named ? tab.name : String(tab.index));

const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export default class ClassicTabs extends View {
  init() {
    this.pressed = null;
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
  }

  // The side panel is remembered per space, as the shipped tab bar does.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    const s = settings();
    const fs = Math.round(Number(s.font_size ?? 14) * 0.875);
    const space = spaces().find((p) => p.active);
    const shown = space?.tabs ?? [];
    const stop = (_e, cx) => cx.stop_propagation();

    const item = (c, i) => {
      const on = c.active;
      const glyph = c.status === "working" ? div().text_color(on ? t.background : t.working).frames(SPIN, 90).child(SPIN[0])
        : c.status === "blocked" || c.status === "done" ? div().text_color(on ? t.background : t[c.status]).child("●")
        : null;
      return h_flex().id(`tab-${c.id}`).h_full().px(10).min_w(80).gap(6).items_center().flex_none()
        .bg(on ? t.ansi4 : t.raised).text_color(on ? t.background : t.muted)
        .when(!on, (el) => el.hover((st) => st.bg(t.hover).text_color(t.foreground)))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: c.index });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .child(div().max_w(200).truncate().child(c.zoomed ? `${label(c)} [z]` : label(c)))
        .when(Boolean(glyph), (el) => el.child(glyph));
    };

    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // With the sidebar folded or hidden, leave the macOS window buttons room.
    const lights = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(6, (root.traffic_lights[0] + 64) / Number(s.zoom ?? 1) - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 6;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    this.syncPanel(space, panel, body, enabled);
    const panelWord = (id) => {
      const on = panel && !panel.hidden && body?.active === id;
      return div().id(`panel-${id}`).px(8).h_full().flex().items_center().cursor_pointer()
        .text_color(on ? t.ansi4 : t.dim).hover((st) => st.text_color(t.foreground))
        .on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        })
        .child(on ? `[${id}]` : id);
    };

    return h_flex().size_full().min_w(0).items_center().gap(4).pl(lights).pr(6).py(4)
      .bg(t.background).font_family(String(s.font ?? "JetBrains Mono")).text_size(fs)
      .on_mouse_up("left", () => { this.pressed = null; })
      .child(h_flex().id("tab-strip").h_full().min_w(0).items_center().gap(4).overflow_x_scrollbar()
        .children(shown.map(item)))
      .child(div().id("tab-new").px(8).h_full().flex().items_center().text_color(t.dim).cursor_pointer()
        .hover((st) => st.text_color(t.foreground))
        .on_mouse_down("left", stop)
        .on_click(() => openOverlay({ mod: "classic-new-menu", kind: "popup", width: 250, height: 543 }))
        .child("+"))
      .child(div().flex_1().h_full())
      .when(enabled.includes("files"), (el) => el.child(panelWord("files")))
      .when(enabled.includes("changes"), (el) => el.child(panelWord("changes")));
  }
}
