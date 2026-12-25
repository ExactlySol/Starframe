import { useState } from "react";
import { pref, useData, ask, toast } from "./store";
import { Pref } from "./model";
import { Select } from "./ui";
const keys = [
  "Background",
  "Sidebar",
  "Panel",
  "Accent",
  "Secondary",
  "Highlight",
  "Text",
  "Muted",
];
const colors = (v: string) =>
  Object.fromEntries(v.split(" ").map((hex, i) => [keys[i], "#" + hex]));
const built = [
  {
    name: "Cosmic Midnight",
    colors: colors("090B14 111522 191E30 8B5CF6 60A5FA C084FC F1F5F9 94A3B8"),
  },
  {
    name: "Starlight Blue & Charcoal",
    colors: colors("0C0D10 13151A 1A1D23 7E9DC4 A7BBD3 A7BBD3 E8EBF0 8B919C"),
  },
  {
    name: "Aurora",
    colors: colors("061512 0C211D 12322B 34D399 67E8F9 A7F3D0 F0FDFA 9FBDB6"),
  },
  {
    name: "Solar Flare",
    colors: colors("170E0B 241611 35231B FB923C FCD34D FDBA74 FFF7ED C7ACA0"),
  },
  {
    name: "Rose Quartz",
    colors: colors("180E19 251526 352035 F472B6 C4B5FD FDA4AF FDF2F8 C7ADC2"),
  },
  {
    name: "Deep Ocean",
    colors: colors("05121E 0B2032 12314A 38BDF8 818CF8 67E8F9 EFFAFF 99B5C9"),
  },
  {
    name: "Ember",
    colors: colors("160B0F 241218 351D22 FB7185 FBAA72 FDA4AF FFF1F2 C7A7AF"),
  },
  {
    name: "Moonstone",
    colors: colors("101113 191B1F 25272C CBD5E1 93C5FD E2E8F0 F8FAFC A1AAB9"),
  },
];
function base(p: Pref) {
  return [...built, ...p.themes].find((x) => x.name === p.theme) || built[0];
}
function current(p: Pref): Record<string, string> {
  return { ...base(p).colors, ...p.palette, Accent: p.accent };
}
export function themeStyle(p: Pref) {
  return Object.fromEntries(
    Object.entries(current(p)).map(([k, v]) => ["--" + k.toLowerCase(), v]),
  );
}
export function Themes() {
  const { p } = useData(),
    [name, N] = useState(""),
    all = [...built, ...p.themes],
    custom = p.themes.some((t) => t.name === p.theme);
  function select(theme: string, themes = p.themes) {
    const item = [...built, ...themes].find((x) => x.name === theme)!;
    N("");
    pref({ theme, themes, accent: item.colors.Accent, palette: {} });
  }
  function save(rename: boolean) {
    const title = name.trim();
    if (!title || all.some((x) => x.name.toLowerCase() === title.toLowerCase()))
      return toast("Choose a unique theme name");
    select(title, [
      ...p.themes.filter((t) => !rename || t.name !== p.theme),
      { name: title, colors: current(p) },
    ]);
  }
  return (
    <div className="panel">
      <h2>Theme</h2>
      <Select
        value={p.theme}
        options={all.map((t) => t.name)}
        set={(v) => select(v)}
      />
      <div className="swatches">
        {keys.map((k) => (
          <label key={k}>
            {k}
            <input
              type="color"
              value={current(p)[k]}
              onChange={(e) =>
                pref(
                  k === "Accent"
                    ? { accent: e.target.value }
                    : { palette: { ...p.palette, [k]: e.target.value } },
                )
              }
            />
          </label>
        ))}
      </div>
      <input
        maxLength={48}
        placeholder="Custom theme name"
        value={name}
        onChange={(e) => N(e.target.value)}
      />
      <div className="row wrap">
        <button className="soft" onClick={() => save(false)}>
          Save as new
        </button>
        {custom && (
          <>
            <button
              onClick={() =>
                select(
                  p.theme,
                  p.themes.map((t) =>
                    t.name === p.theme ? { ...t, colors: current(p) } : t,
                  ),
                )
              }
            >
              Save
            </button>
            <button onClick={() => save(true)}>Rename</button>
            <button
              onClick={async () => {
                if (await ask("Delete " + p.theme + "?"))
                  select(
                    built[0].name,
                    p.themes.filter((t) => t.name !== p.theme),
                  );
              }}
            >
              Delete
            </button>
          </>
        )}
        <button onClick={() => select(p.theme)}>Reset colors</button>
      </div>
    </div>
  );
}
export const standard = [
  "Library",
  "Games",
  "Favorites",
  "Recent",
  "Collections",
  "Edited Clips",
  "Uploaded Clips",
  "#My games",
  "@Games",
];
export function move<T>(list: T[], from: number, to: number) {
  const copy = list.slice();
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
}
export function flip(list: string[], key: string) {
  return list.includes(key) ? list.filter((x) => x !== key) : [...list, key];
}
export function Layout() {
  const { p } = useData(),
    list = p.layout.length ? p.layout : standard,
    [title, T] = useState(""),
    [drag, D] = useState(-1);
  function reorder(i: number, j: number) {
    if (j >= 0 && j < list.length && i !== j)
      pref({ layout: move(list, i, j) });
  }
  return (
    <div className="panel">
      <h2>Sidebar layout</h2>
      <p>
        Drag a handle to move a row. Enter an emoji or symbol to replace its
        icon. Section headings group the rows below.
      </p>
      {list.map((key, i) => (
        <div key={key} className="row layoutRow" data-index={i}>
          <button
            title="Drag to reorder"
            style={{ cursor: "grab", touchAction: "none" }}
            onPointerDown={(e) => {
              D(i);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerUp={(e) => {
              const target = document
                .elementFromPoint(e.clientX, e.clientY)
                ?.closest<HTMLElement>("[data-index]");
              if (target && drag >= 0)
                reorder(drag, Number(target.dataset.index));
              D(-1);
            }}
          >
            ⠿
          </button>
          <input
            type="checkbox"
            title="Visible"
            checked={!p.hidden.includes(key)}
            onChange={() => pref({ hidden: flip(p.hidden, key) })}
          />
          <input
            className="symbol"
            title="Custom icon"
            placeholder="◇"
            maxLength={5}
            value={p.symbols[key] || ""}
            onChange={(e) =>
              pref({ symbols: { ...p.symbols, [key]: e.target.value } })
            }
          />
          <span className="grow ell">
            {key === "@Games" ? "Game list" : key}
          </span>
          <button onClick={() => reorder(i, i - 1)}>↑</button>
          <button onClick={() => reorder(i, i + 1)}>↓</button>
          {key.startsWith("#") && (
            <button
              onClick={() => pref({ layout: list.filter((x) => x !== key) })}
            >
              ×
            </button>
          )}
        </div>
      ))}
      <div className="row">
        <input
          className="grow"
          placeholder="Section name"
          value={title}
          onChange={(e) => T(e.target.value)}
        />
        <button
          onClick={() => {
            const key = "#" + title.trim();
            if (key.length > 1 && !list.includes(key)) {
              pref({ layout: [key, ...list] });
              T("");
            }
          }}
        >
          Add section
        </button>
      </div>
      <button
        onClick={() =>
          pref({ layout: [], hidden: [], folded: [], symbols: {}, pins: [] })
        }
      >
        Reset sidebar layout
      </button>
    </div>
  );
}
