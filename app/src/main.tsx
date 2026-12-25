import { WhatsNew } from "./about";
import { Uploads } from "./uploads";
import { Rules, Preview, GameCover } from "./libraryTools";
import { enqueue, QueueButton } from "./queue";
import { originalIds, visibleClips, validTrim } from "./model";
import { Sequence, DraftList, createSequence, marker } from "./sequence";
import { erase, retry } from "./store";
import { selectIds } from "./model";
import { themeStyle, standard, flip, move } from "./custom";
import { GameMenu, Glyph, Assignment, useSteam, SteamSearch } from "./games";
import React, { useState, useRef, useMemo, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Library,
  Gamepad2,
  Star,
  Clock3,
  Folders,
  Scissors,
  CloudUpload,
  Settings2,
  PanelLeft,
  Search,
  FolderPlus,
  LayoutGrid,
  List,
  SlidersHorizontal,
  Plus,
  X,
  RefreshCw,
  Play,
  Ellipsis,
  Share2,
  Film,
  ChevronDown,
  HardDrive,
  FolderOpen,
  Trash2,
  Copy,
  Tag,
  Image,
  PenLine,
  Check,
  MonitorPlay,
  ArrowRight,
} from "lucide-react";
import {
  boot,
  recover,
  useData,
  patch,
  put,
  call,
  asset,
  addFolders,
  pref,
  scan,
  remove,
  forgetClip,
  forgetMissing,
  removeCategory,
  copy,
  priority,
  toast,
  pick,
  data,
  ask,
} from "./store";
import { Clip, clock, bytes, date, empty, filter, sorts, split } from "./model";
import { Modal, Select, Range } from "./ui";
import { Settings } from "./settings";
import { Player, Share } from "./player";
import "./style.css";
const nav = {
  Library,
  Games: Gamepad2,
  Favorites: Star,
  Recent: Clock3,
  Collections: Folders,
  "Edited Clips": Scissors,
  "Uploaded Clips": CloudUpload,
  Settings: Settings2,
};
type Page = keyof typeof nav;
function Title({ c }: { c: Clip }) {
  const [editing, E] = useState(false);
  const cancel = useRef(false);
  if (!editing)
    return (
      <b
        className="grow ell clip-title"
        title="Double-click to rename"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => {
          e.stopPropagation();
          cancel.current = false;
          E(true);
        }}
      >
        {c.title}
      </b>
    );
  return (
    <input
      aria-label="Library title"
      className="grow rename"
      autoFocus
      defaultValue={c.title}
      onClick={(e) => e.stopPropagation()}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape" || e.key === "Enter") {
          cancel.current = e.key === "Escape";
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        E(false);
        const title = e.target.value.trim();
        if (!cancel.current && title && title !== c.title) patch(c, { title });
      }}
    />
  );
}
function Poster({ c }: { c: Clip }) {
  const [src, set] = useState("");
  useEffect(() => priority(c.id), [c.id]);
  useEffect(() => {
    let live = true;
    if (c.thumb)
      asset(c, true)
        .then((x) => {
          if (live) set(x);
        })
        .catch(() => {
          if (live && !c.offline)
            patch(c, { thumb: "" }).then(() => {
              priority(c.id)();
            });
        });
    else set("");
    return () => {
      live = false;
    };
  }, [c.thumb, c.rev]);
  return (
    <>
      {src ? <img src={src} /> : <Film />}
      <span className="duration">
        {c.offline
          ? "Offline"
          : c.error
            ? "Unreadable"
            : c.duration
              ? clock(c.duration)
              : "Indexing"}
      </span>
      <span className="play">
        <Play fill="currentColor" />
      </span>
    </>
  );
}
function LibraryView({
  ids,
  select,
  items,
  action,
}: {
  ids: Set<string>;
  select: (id: string, e: React.MouseEvent) => void;
  items: Clip[];
  action: (c: Clip, name: string, e?: React.MouseEvent) => void;
}) {
  const { p, clips } = useData(),
    ref = useRef<HTMLDivElement>(null),
    [width, set] = useState(950);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => set(e.contentRect.width));
    o.observe(ref.current!);
    return () => o.disconnect();
  }, []);
  const list = p.view === "List",
    gap = p.compact ? 10 : 18,
    cols = list ? 1 : Math.max(1, Math.floor((width + gap) / (p.size + gap))),
    height = list
      ? 92
      : Math.ceil((((width - gap * (cols - 1)) / cols) * 9) / 16) +
        (p.compact ? 92 : 108) +
        gap;
  const virtual = useVirtualizer({
    count: Math.ceil(items.length / cols),
    estimateSize: () => height,
    getScrollElement: () => ref.current,
    overscan: 2,
  });
  useEffect(() => virtual.measure(), [height, cols]);
  return (
    <div ref={ref} className={"gallery scroll " + (list ? "list" : "")}>
      <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
        {virtual.getVirtualItems().map((row) => (
          <div
            key={row.key}
            style={{
              position: "absolute",
              top: row.start,
              left: 0,
              right: 0,
              display: "grid",
              gridTemplateColumns: "repeat(" + cols + ",minmax(0,1fr))",
              gap,
            }}
          >
            {items.slice(row.index * cols, (row.index + 1) * cols).map((c) => (
              <article
                key={c.id}
                className={ids.has(c.id) ? "picked" : ""}
                title={c.error || c.title}
                onContextMenu={(e) => {
                  e.preventDefault();
                  action(c, "More", e);
                }}
                onClick={(e) =>
                  e.ctrlKey || e.shiftKey || ids.size
                    ? select(c.id, e)
                    : action(c, "Play")
                }
              >
                <div className="poster">
                  <Preview clip={c} />
                  <Poster c={c} />
                  {(p.checks || ids.size > 0) && (
                    <input
                      type="checkbox"
                      className="pickClip"
                      aria-label={"Select " + c.title}
                      readOnly
                      checked={ids.has(c.id)}
                      onClick={(e) => {
                        e.stopPropagation();
                        select(c.id, e);
                      }}
                    />
                  )}
                  <button
                    className={"fav " + (c.favorite ? "gold" : "")}
                    title="Favorite"
                    onClick={(e) => {
                      e.stopPropagation();
                      patch(c, { favorite: !c.favorite });
                    }}
                  >
                    <Star fill={c.favorite ? "currentColor" : "none"} />
                  </button>
                </div>
                <div
                  className="details grow"
                  title={
                    c.parentId
                      ? "Original · " +
                        (clips.find((x) => x.id === c.parentId)?.title ||
                          "Unavailable")
                      : c.title
                  }
                >
                  <div className="row">
                    <Title c={c} />
                    {c.link && <CloudUpload className="green" />}
                    {c.edited && <Scissors />}
                  </div>
                  <div className="meta">
                    <Glyph name={c.game} />
                    <span className="ell">
                      {p.gameTitles[c.game] || c.game}
                    </span>{" "}
                    · {new Date(date(c)).toLocaleDateString()} · {bytes(c.size)}
                  </div>
                </div>
                <div
                  className="actions row"
                  onClick={(e) => e.stopPropagation()}
                >
                  {(
                    [
                      ["Play", Play],
                      ["Edit", Scissors],
                      ["Share", Share2],
                      ["More", Ellipsis],
                    ] as const
                  ).map(([name, Icon]) => (
                    <button
                      title={name}
                      key={name}
                      onClick={(e) => action(c, name, e)}
                    >
                      <Icon />
                      {name === "Share" && (
                        <span className="quick-label">Share</span>
                      )}
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
function App() {
  const { clips, p, ready, scanning, message } = useData(),
    [page, pageSet] = useState<Page>("Library"),
    [f, F] = useState(empty),
    [filters, toggle] = useState(false),
    [dialog, D] = useState(""),
    [selected, C] = useState<Clip>(),
    [player, P] = useState<{ id: string; edit: boolean }>(),
    [group, G] = useState(""),
    [categoryMenu, setCategoryMenu] = useState(""),
    [menu, M] = useState<number[]>([]);
  const library = useMemo(
    () => visibleClips(clips, p.hideOriginals),
    [clips, p.hideOriginals],
  );
  const games = useMemo(
    () => [...new Set([...p.games, ...clips.map((c) => c.game)])].sort(),
    [p.games, clips],
  );
  useSteam(games, ready && p.steam && games.length > 0);
  const collections = useMemo(
    () =>
      [
        ...new Set([...p.collections, ...clips.flatMap((c) => c.collections)]),
      ].sort(),
    [p.collections, clips],
  );
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of library) map.set(c.game, (map.get(c.game) || 0) + 1);
    return map;
  }, [library]);
  const covers = useMemo(() => {
    const map = new Map<string, Clip>();
    if (page === "Games")
      for (const c of library)
        if (
          c.thumb &&
          !c.offline &&
          (!map.has(c.game) || c.stamp > map.get(c.game)!.stamp)
        )
          map.set(c.game, c);
    return map;
  }, [library, page]);
  function applyRule(r: (typeof p.rules)[number]) {
    go("Library");
    F({ ...empty, ...r.filters });
    toggle(true);
    void pref({ sort: r.sort });
  }
  const items = useMemo(
    () =>
      filter(
        page === "Library" || page === "Games" ? library : clips,
        page,
        f,
        p.sort,
        p.gameTitles,
      ),
    [clips, library, page, f, p.sort, p.gameTitles],
  );
  const close = () => {
    D("");
    M([]);
    setCategoryMenu("");
  };
  const gameContext = (e: React.MouseEvent, g: string) => {
    e.preventDefault();
    e.stopPropagation();
    close();
    setCategoryMenu(g);
    M([
      Math.max(0, Math.min(innerWidth - 240, e.clientX)),
      Math.max(0, Math.min(innerHeight - 112, e.clientY)),
    ]);
  };
  function go(next: Page, game = "", collection = "") {
    pageSet(next);
    F({ ...empty, game, collection });
    close();
    toggle(false);
  }
  const browse =
    page !== "Games" && page !== "Collections" && page !== "Settings";
  function action(c: Clip, name: string, e?: React.MouseEvent) {
    close();
    C(c);
    if (name === "More") {
      M([
        Math.min(innerWidth - 240, e!.clientX),
        Math.max(
          0,
          Math.min(innerHeight - Math.min(570, innerHeight * 0.75), e!.clientY),
        ),
      ]);
      return;
    }
    if (name === "Favorite") return void patch(c, { favorite: !c.favorite });
    if (name === "Copy file path") return void copy(c.path);
    if (name === "Delete") return void remove(c);
    if (
      c.offline &&
      !["Rename clip", "Change game", "Tags & collections"].includes(name)
    )
      return toast("File unavailable. Reconnect the drive and refresh.");
    switch (name) {
      case "New sequence":
        void sequence([c]);
        break;
      case "Play":
      case "Edit":
        P({ id: c.id, edit: name === "Edit" });
        patch(c, { last: Date.now() });
        break;
      case "Open file location":
        call("location", { id: c.id });
        break;
      case "Regenerate thumbnail":
        call("thumb", { id: c.id, force: true }).then((x) => put(x));
        break;
      default:
        D(name);
    }
  }
  const [draftId, openDraft] = useState("");
  const [resumeId, resume] = useState(() => localStorage.getItem(marker) || "");
  const [recovery, setRecovery] = useState<{
    id: string;
    range: number[];
    stamp: number;
  } | null>(() => {
    try {
      return JSON.parse(
        localStorage.getItem("starframe.trimRecovery") || "null",
      );
    } catch {
      return null;
    }
  });
  const recoverClip = clips.find(
    (c) =>
      c.id === recovery?.id &&
      c.stamp === recovery.stamp &&
      !c.offline &&
      validTrim(c, recovery.range),
  );
  function clearRecovery() {
    setRecovery(null);
    localStorage.removeItem("starframe.trimRecovery");
  }
  const interrupted = p.sequences.find((d) => d.id === resumeId);
  function dismissDraft() {
    localStorage.removeItem(marker);
    resume("");
  }
  const draft = p.sequences.find((d) => d.id === draftId);
  async function sequence(list: Clip[]) {
    close();
    openDraft(await createSequence(list, cuts.current));
  }
  const [ids, setIds] = useState<string[]>([]),
    cuts = useRef(new Map<string, [number, number]>()),
    anchor = useRef(""),
    [project, Project] = useState<string[]>([]),
    [bulk, B] = useState(""),
    [value, V] = useState(""),
    [progress, R] = useState("");
  useEffect(() => {
    cuts.current.clear();
  }, [ids]);
  const chosen = useMemo(() => new Set(ids), [ids]),
    picked = useMemo(
      () => items.filter((c) => chosen.has(c.id)),
      [items, chosen],
    );
  useEffect(() => {
    setIds([]);
    anchor.current = "";
  }, [page, f]);
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        draft ||
        !browse ||
        dialog ||
        player ||
        progress ||
        (e.target as HTMLElement)?.closest?.(
          "input,textarea,select,[contenteditable]",
        )
      )
        return;
      if (e.ctrlKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setIds(items.map((c) => c.id));
      }
      if (e.key === "Escape") setIds([]);
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [draft, browse, dialog, player, items, progress]);
  async function apply() {
    const text = value.trim();
    if (!bulk || !picked.length) return;
    if (["Game", "Collection", "Add tag", "Remove tag"].includes(bulk) && !text)
      return toast("Enter a value");
    if (bulk === "Remove missing") {
      await forgetMissing(picked);
      setIds([]);
      return;
    }
    if (bulk === "Delete" && picked.some((c) => c.offline))
      return toast(
        "Use Remove missing first, then select the files to delete.",
      );
    if (bulk === "New sequence") return sequence(picked);
    if (bulk === "Edit together") {
      const list = picked.filter((c) => !c.offline);
      if (!list.length) return toast("Reconnect the recordings first.");
      Project(list.map((c) => c.id));
      action(list[0], "Edit");
      return;
    }
    if (
      bulk === "Delete" &&
      !(await ask(
        "Delete " +
          picked.length +
          " original files from disk? External drives may delete permanently.\n" +
          picked
            .slice(0, 10)
            .map((c) => c.path)
            .join("\n") +
          (picked.length > 10 ? "\n…" : ""),
      ))
    )
      return;
    const folder = bulk === "Export" ? await pick("folder") : null;
    if (bulk === "Export" && !folder) return;
    if (folder) {
      enqueue(
        picked.map((c) => ({
          op: "export" as const,
          args: {
            id: c.id,
            start: cuts.current.get(c.id)?.[0] ?? 0,
            end: cuts.current.get(c.id)?.[1] ?? c.duration,
            folder,
            format: p.format,
            name:
              c.title.replace(/[\\/:*?"<>|]/g, "_") + "-" + c.id.slice(0, 8),
            quality: p.quality,
            resolution: p.resolution,
            encoder: p.encoder,
            mix: c.mix,
          },
        })),
      );
      setIds([]);
      return;
    }
    let count = 0;
    try {
      for (const c of picked) {
        R(bulk + " · " + (count + 1) + " / " + picked.length);
        const add = (a: string[]) => [...new Set([...a, text])];
        if (bulk === "Delete") await erase(c);
        else
          await patch(
            c,
            bulk === "Game"
              ? { game: text }
              : bulk === "Collection"
                ? { collections: add(c.collections) }
                : bulk === "Add tag"
                  ? { tags: add(c.tags) }
                  : bulk === "Remove tag"
                    ? { tags: c.tags.filter((v) => v !== text) }
                    : { favorite: bulk === "Favorite" },
          );
        count++;
      }
      if (folder) retry();
      if (bulk === "Game")
        toast("Changed game for " + picked.length + " clips to " + text);
      if (bulk === "Delete" || folder || bulk === "Game") setIds([]);
      toast("Updated " + count + " clips");
    } catch (e) {
      toast("Stopped after " + count + " clips. " + e);
    } finally {
      R("");
    }
  }
  const active = clips.find((c) => c.id === player?.id);
  const organize = page === "Games",
    groups = organize ? games : collections;
  const set = (k: keyof typeof f) => (v: string) => F({ ...f, [k]: v });
  const menuItems = [
    ["Play", Play],
    ["Edit", Scissors],
    ["New sequence", Scissors],
    ["Rename clip", PenLine],
    ["Rename File", PenLine],
    ["Change game", Gamepad2],
    ["Tags & collections", Tag],
    ["Favorite", Star],
    ["Regenerate thumbnail", Image],
    ["Copy file path", Copy],
    ["Open file location", FolderOpen],
    ["Share", Share2],
    ["Delete", Trash2],
  ] as const;
  if (!ready && data().failure)
    return (
      <div className="veil">
        <div className="modal">
          <h2>Library unavailable</h2>
          <p>{data().failure}</p>
          {data().recoverable && (
            <>
              <p>
                Close other copies of Starframe and retry. You can also restore
                a trusted library backup. Starframe will keep the unreadable
                files in the backups folder.
              </p>
              <button
                onClick={async () => {
                  const path = await pick("sqlite");
                  if (
                    path &&
                    (await ask(
                      "Archive the current library and recover from this backup?\n\n" +
                        path,
                    ))
                  )
                    await recover("rescue", path);
                }}
              >
                Restore backup
              </button>
            </>
          )}
          {message && <p>{message}</p>}
        </div>
      </div>
    );
  if (!ready)
    return <div className="center">{message || "Opening Starframe…"}</div>;
  return (
    <div
      className={
        "shell " +
        (p.collapsed ? "collapsed " : "") +
        (p.compact ? "compact " : "") +
        (p.low || !p.animations ? "static" : "")
      }
      style={themeStyle(p) as React.CSSProperties}
      onContextMenu={(e) => {
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
      }}
    >
      {interrupted && !recovery && !draft && !player && (
        <Modal title="Interrupted project" close={dismissDraft}>
          <p>Resume {interrupted.name || "Untitled"} from the last autosave?</p>
          <button onClick={dismissDraft}>Keep in Drafts</button>
          <button
            className="primary"
            onClick={() => {
              dismissDraft();
              openDraft(interrupted.id);
            }}
          >
            Resume project
          </button>
        </Modal>
      )}
      {p.started &&
        !interrupted &&
        !recovery &&
        !draft &&
        !player &&
        !dialog && <WhatsNew />}
      {recovery && !draft && !player && (
        <Modal title="Interrupted edit" close={clearRecovery}>
          <p>
            {recoverClip
              ? "Restore the last trim for " + recoverClip.title + "?"
              : "The original recording has changed or is offline."}
          </p>
          <button onClick={clearRecovery}>Discard recovery</button>
          {recoverClip && (
            <button
              className="primary"
              onClick={() => {
                const { id, range } = recovery;
                cuts.current.set(id, [range[0], range[1]]);
                Project([id]);
                P({ id, edit: true });
                setRecovery(null);
              }}
            >
              Restore trim
            </button>
          )}
        </Modal>
      )}
      {draft ? (
        <Sequence key={draft.id} draft={draft} close={() => openDraft("")} />
      ) : active && player ? (
        <Player
          key={active.id}
          c={active}
          edit={player.edit}
          cuts={project.includes(active.id) ? cuts.current : undefined}
          items={
            project.length
              ? clips
                  .filter((c) => project.includes(c.id))
                  .sort((a, b) => project.indexOf(a.id) - project.indexOf(b.id))
              : items
          }
          open={(c, e = false) => action(c, e ? "Edit" : "Play")}
          close={() => {
            P(undefined);
            Project([]);
          }}
        />
      ) : (
        <>
          <aside>
            <div className="brand">
              <img src="/logo.svg" />
              <strong>Starframe</strong>
            </div>
            <div className="grow scroll">
              {(() => {
                let folded = false;
                return (p.layout.length ? p.layout : standard).map((key) => {
                  const symbol = p.symbols[key];
                  if (key.startsWith("#")) {
                    folded = !p.hidden.includes(key) && p.folded.includes(key);
                    return p.hidden.includes(key) ? null : (
                      <button
                        className="caption"
                        key={key}
                        title={key.slice(1)}
                        onClick={() => pref({ folded: flip(p.folded, key) })}
                      >
                        {symbol || (folded ? "▸" : "▾")}
                        <span>{key.slice(1)}</span>
                      </button>
                    );
                  }
                  if (folded || p.hidden.includes(key)) return null;
                  if (key === "@Games")
                    return (
                      <div key={key}>
                        <button
                          title="Add game"
                          onClick={() => {
                            G("");
                            D("Add game");
                          }}
                        >
                          {symbol || <Plus />}
                          <span>Add game</span>
                        </button>
                        {[
                          ...p.pins.filter((g) => games.includes(g)),
                          ...games.filter((g) => !p.pins.includes(g)),
                        ].map((g) => {
                          const i = p.pins.indexOf(g);
                          return (
                            <div
                              key={g}
                              className="gameRow"
                              onContextMenu={(e) => gameContext(e, g)}
                            >
                              <button
                                title={g}
                                className={f.game === g ? "active" : ""}
                                onClick={() => go("Library", g)}
                              >
                                <Glyph name={g} />
                                <span className="ell">
                                  {p.gameTitles[g] || g}
                                </span>
                                <small>{counts.get(g) || 0}</small>
                              </button>
                              {i > 0 && (
                                <button
                                  title="Move up"
                                  onClick={() =>
                                    pref({ pins: move(p.pins, i, i - 1) })
                                  }
                                >
                                  ↑
                                </button>
                              )}
                              <button
                                title={
                                  i < 0 ? "Pin favorite" : "Unpin favorite"
                                }
                                onClick={() => pref({ pins: flip(p.pins, g) })}
                              >
                                {i < 0 ? "☆" : "★"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    );
                  const Icon = nav[key as Page];
                  return Icon ? (
                    <button
                      key={key}
                      title={key}
                      className={page === key && !f.game ? "active" : ""}
                      onClick={() => go(key as Page)}
                    >
                      {symbol || <Icon />}
                      <span>{key}</span>
                      {key === "Library" && <small>{clips.length}</small>}
                    </button>
                  ) : null;
                });
              })()}
            </div>
            <button
              title="Settings"
              className={page === "Settings" ? "active" : ""}
              onClick={() => go("Settings")}
            >
              <Settings2 />
              <span>Settings</span>
            </button>
            <button
              title="Toggle sidebar"
              onClick={() => pref({ collapsed: !p.collapsed })}
            >
              <PanelLeft />
              <span>Collapse sidebar</span>
            </button>
          </aside>
          <main>
            <header>
              <div className="row">
                <h1>{f.collection || f.game || page}</h1>
                {browse && <small className="pill">{items.length} clips</small>}
                <div className="grow" />
                {scanning && <span>Scanning…</span>}
                <button
                  title="Refresh library"
                  onClick={scan}
                  disabled={scanning}
                >
                  <RefreshCw />
                </button>
                <Uploads />
                <QueueButton />
                <button onClick={() => D("Drafts")}>
                  Drafts · {p.sequences.length}
                </button>
                <button className="soft" onClick={addFolders}>
                  <FolderPlus /> Import
                </button>
                <button
                  className="primary"
                  onClick={() => (clips.length ? D("New edit") : addFolders())}
                >
                  <Scissors /> New Edit
                </button>
              </div>
            </header>
            {browse ? (
              <>
                <div className="row toolbar">
                  <div className="search grow">
                    <Search />
                    <input
                      placeholder="Search clips, games, tags…"
                      value={f.search}
                      onChange={(e) => set("search")(e.target.value)}
                    />
                    {f.search && (
                      <button onClick={() => set("search")("")}>
                        <X />
                      </button>
                    )}
                  </div>
                  <button
                    className={
                      filters || Object.values(f).some(Boolean)
                        ? "active"
                        : "soft"
                    }
                    onClick={() => toggle(!filters)}
                  >
                    <SlidersHorizontal /> Filters <ChevronDown />
                  </button>
                  <Select
                    options={sorts}
                    value={p.sort}
                    set={(sort) => pref({ sort })}
                  />
                  <div className="row switch">
                    {[LayoutGrid, List].map((Icon, i) => (
                      <button
                        title={i ? "List" : "Grid"}
                        key={i}
                        className={
                          p.view === (i ? "List" : "Grid") ? "active" : ""
                        }
                        onClick={() => pref({ view: i ? "List" : "Grid" })}
                      >
                        <Icon />
                      </button>
                    ))}
                  </div>
                  {p.view === "Grid" && (
                    <Range
                      title="Thumbnail size"
                      value={p.size}
                      min={245}
                      max={500}
                      step={5}
                      set={(size) => pref({ size })}
                    />
                  )}
                </div>
                {filters && (
                  <div className="row filters">
                    <GameMenu
                      label="Game"
                      value={f.game}
                      options={games}
                      set={set("game")}
                    />
                    <Select
                      label="Collection"
                      value={f.collection}
                      options={collections}
                      set={set("collection")}
                    />
                    <Select
                      label="Duration"
                      value={f.duration}
                      options={["Short clips", "1–10 min", "Full recordings"]}
                      set={set("duration")}
                    />
                    <Select
                      label="File size"
                      value={f.size}
                      options={[
                        "< 100 MB",
                        "100 MB – 1 GB",
                        "≥ 1 GB",
                        "≥ 5 GB",
                      ]}
                      set={set("size")}
                    />
                    <Select
                      label="Status"
                      value={f.status}
                      options={[
                        "Favorites",
                        "Edited",
                        "Uploaded",
                        "Unuploaded",
                      ]}
                      set={set("status")}
                    />
                    From
                    <input
                      type="date"
                      value={f.date}
                      onChange={(e) => set("date")(e.target.value)}
                    />
                    to
                    <input
                      type="date"
                      value={f.until}
                      onChange={(e) => set("until")(e.target.value)}
                    />
                    <input
                      value={f.tag}
                      placeholder="Exact tag"
                      aria-label="Exact tag"
                      onChange={(e) => set("tag")(e.target.value)}
                    />
                    <label>
                      <input
                        type="checkbox"
                        checked={f.favorite}
                        onChange={(e) =>
                          F({ ...f, favorite: e.target.checked })
                        }
                      />{" "}
                      Favorites only
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={f.edited}
                        onChange={(e) => F({ ...f, edited: e.target.checked })}
                      />{" "}
                      Edited only
                    </label>
                    <button onClick={() => F(empty)}>Clear filters</button>
                    <Rules filters={f} apply={applyRule} />
                  </div>
                )}
                {items.length ? (
                  <>
                    {picked.length > 0 && (
                      <div className="row bulkBar">
                        <b>
                          {picked.length} selected
                          {cuts.current.size
                            ? " · " + cuts.current.size + " trimmed"
                            : ""}
                        </b>
                        <select
                          value={bulk}
                          onChange={(e) => {
                            B(e.target.value);
                            V("");
                          }}
                        >
                          {[
                            "",
                            "New sequence",
                            "Edit together",
                            "Collection",
                            "Game",
                            "Add tag",
                            "Remove tag",
                            "Favorite",
                            "Unfavorite",
                            "Export",
                            "Remove missing",
                            "Delete",
                          ].map((x) => (
                            <option key={x} value={x}>
                              {x === "Game"
                                ? "Change game"
                                : x || "Choose action"}
                            </option>
                          ))}
                        </select>
                        {[
                          "Collection",
                          "Game",
                          "Add tag",
                          "Remove tag",
                        ].includes(bulk) && (
                          <>
                            <input
                              list={bulk === "Game" ? "bulkGames" : undefined}
                              placeholder={
                                bulk === "Game" ? "Choose or enter game" : bulk
                              }
                              value={value}
                              onChange={(e) => V(e.target.value)}
                            />
                            {bulk === "Game" && (
                              <datalist id="bulkGames">
                                {games.map((g) => (
                                  <option key={g} value={g} />
                                ))}
                              </datalist>
                            )}
                          </>
                        )}
                        <button
                          className="primary"
                          disabled={!bulk || !!progress}
                          onClick={apply}
                        >
                          Apply
                        </button>
                        <button
                          disabled={!!progress}
                          onClick={() => setIds([])}
                        >
                          Clear
                        </button>
                      </div>
                    )}
                    <LibraryView
                      ids={chosen}
                      select={(id, e) => {
                        setIds(
                          selectIds(
                            items,
                            ids,
                            anchor.current,
                            id,
                            e.shiftKey,
                            e.ctrlKey,
                          ),
                        );
                        if (!e.shiftKey) anchor.current = id;
                      }}
                      items={items}
                      action={action}
                    />
                  </>
                ) : (
                  <div className="center grow">
                    <MonitorPlay />
                    <h2>
                      {clips.length
                        ? "No matching clips"
                        : "Your library is ready"}
                    </h2>
                    <p>
                      {clips.length
                        ? "Try a different view or clear your filters."
                        : "Choose folders to bring your recordings into view."}
                    </p>
                    <button
                      className="soft"
                      onClick={() =>
                        clips.length ? go("Library") : addFolders()
                      }
                    >
                      {clips.length ? "Show all clips" : "Choose folders"}
                    </button>
                  </div>
                )}
                <footer>
                  <HardDrive /> Local library <span>·</span>{" "}
                  {bytes(items.reduce((a, c) => a + c.size, 0))}
                  <div className="grow" />
                  {items.some((c) => c.offline) && (
                    <button
                      onClick={() =>
                        forgetMissing(items.filter((c) => c.offline))
                      }
                    >
                      Remove missing ({items.filter((c) => c.offline).length})
                    </button>
                  )}
                  {p.low
                    ? "Low Resource Mode"
                    : clips.filter((c) => c.offline).length + " offline"}
                </footer>
              </>
            ) : page === "Settings" ? (
              <Settings />
            ) : (
              <div className="scroll grow">
                <div className="groups">
                  <button
                    className="add"
                    onClick={() => {
                      G("");
                      D(organize ? "Add game" : "New collection");
                    }}
                  >
                    <Plus /> {organize ? "Add game" : "New collection"}
                  </button>
                  {!organize &&
                    p.rules
                      .filter((r) => r.smart)
                      .map((r) => (
                        <button
                          className="group smartCard"
                          key={"smart:" + r.name}
                          onClick={() => applyRule(r)}
                        >
                          <small>Smart collection</small>
                          <h2>{r.name}</h2>
                          {
                            filter(
                              clips,
                              "Library",
                              { ...empty, ...r.filters },
                              r.sort,
                            ).length
                          }{" "}
                          clips
                        </button>
                      ))}
                  {groups.map((g) => (
                    <div
                      key={g}
                      className="group"
                      onContextMenu={
                        organize ? (e) => gameContext(e, g) : undefined
                      }
                      style={{
                        backgroundImage: p.art[g]
                          ? "url(" + p.art[g] + ")"
                          : "",
                      }}
                      onClick={() =>
                        go("Library", organize ? g : "", organize ? "" : g)
                      }
                    >
                      <div className="row">
                        {organize && !p.art[g] && covers.has(g) && (
                          <GameCover clip={covers.get(g)!} />
                        )}
                        <Glyph name={g} />
                        <div className="grow" />
                        <button
                          title="Manage"
                          onClick={(e) => {
                            e.stopPropagation();
                            G(g);
                            D(organize ? "Manage game" : "Collection artwork");
                          }}
                        >
                          <Ellipsis />
                        </button>
                      </div>
                      <h2>{organize ? p.gameTitles[g] || g : g}</h2>
                      {organize
                        ? counts.get(g) || 0
                        : clips.filter((c) => c.collections.includes(g))
                            .length}{" "}
                      clips
                    </div>
                  ))}
                </div>
              </div>
            )}
          </main>
        </>
      )}
      {progress && (
        <Modal title={progress}>
          <p>Processing selected clips…</p>
        </Modal>
      )}
      {!p.started && (
        <div className="veil welcome">
          <div className="intro">
            <img src="/logo.svg" />
            <div className="eyebrow">STARFRAME</div>
            <h1>Set up your library</h1>
            <p>
              Select folders containing your recordings.
              <br />
              Your videos stay exactly where they are.
            </p>
            <button className="primary" onClick={addFolders}>
              <FolderPlus /> Choose clip folders <ArrowRight />
            </button>
            <button onClick={() => pref({ started: true })}>
              Skip for now
            </button>
          </div>
        </div>
      )}
      {menu.length > 0 && categoryMenu && (
        <div className="outside" onClick={close} onContextMenu={close}>
          <div
            className="menu"
            onClick={(e) => e.stopPropagation()}
            style={{ left: menu[0], top: menu[1] }}
          >
            <button
              onClick={() => {
                close();
                G(categoryMenu);
                D("Manage game");
              }}
            >
              Manage game
            </button>
            {categoryMenu !== "Uncategorized" && (
              <button
                className="danger"
                onClick={async () => {
                  close();
                  if (
                    (await removeCategory(categoryMenu)) &&
                    f.game === categoryMenu
                  )
                    go("Library");
                }}
              >
                Remove from Starframe
              </button>
            )}
          </div>
        </div>
      )}
      {menu.length > 0 && !categoryMenu && selected && (
        <div className="outside" onClick={close} onContextMenu={close}>
          <div
            className="menu"
            onClick={(e) => e.stopPropagation()}
            style={{ left: menu[0], top: menu[1] }}
          >
            {originalIds(selected).map((parentId) => (
              <button
                key={parentId}
                style={{ display: "block", textAlign: "left" }}
                onClick={() => {
                  const original = clips.find((c) => c.id === parentId);
                  if (original) action(original, "Play");
                  else toast("Original no longer indexed");
                }}
              >
                View Original Recording
                <small className="ell" style={{ display: "block" }}>
                  {clips.find((x) => x.id === parentId)?.title || "Unavailable"}
                </small>
              </button>
            ))}
            {clips.some(
              (c) =>
                c.parentId === selected.id ||
                c.parentIds?.includes(selected.id),
            ) && (
              <button
                onClick={() => {
                  close();
                  D("Associated edits");
                }}
              >
                View Associated Edits
              </button>
            )}
            <button
              className="danger"
              onClick={() => {
                close();
                void forgetClip(selected);
              }}
            >
              Remove from Starframe
            </button>
            {menuItems
              .filter(([n]) => !selected.offline || n !== "Delete")
              .map(([n, Icon]) => (
                <button
                  key={n}
                  className={n === "Delete" ? "danger" : ""}
                  onClick={() => action(selected, n)}
                >
                  <Icon />
                  {n === "Favorite"
                    ? selected.favorite
                      ? "Remove favorite"
                      : "Add to favorites"
                    : n === "Delete"
                      ? "Delete file from disk"
                      : n}
                </button>
              ))}
          </div>
        </div>
      )}
      {dialog === "Share" && selected ? (
        <Share c={selected} close={close} />
      ) : (
        dialog && (
          <Modal title={dialog} close={close}>
            {dialog === "Drafts" ? (
              <DraftList
                open={(id) => {
                  close();
                  openDraft(id);
                }}
              />
            ) : dialog === "Associated edits" ? (
              <Chooser
                clips={clips.filter(
                  (c) =>
                    c.parentId === selected?.id ||
                    c.parentIds?.includes(selected!.id),
                )}
                choose={(c) => action(c, "Play")}
              />
            ) : dialog === "New edit" ? (
              <Chooser clips={clips} choose={(c) => action(c, "Edit")} />
            ) : [
                "Add game",
                "New collection",
                "Manage game",
                "Collection artwork",
              ].includes(dialog) ? (
              <GroupForm
                game={dialog.includes("game")}
                group={group}
                games={games}
                close={close}
              />
            ) : (
              selected && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const a = new FormData(e.currentTarget),
                      text = (k: string) => String(a.get(k) || "").trim();
                    if (dialog === "Rename File") {
                      const name = text("filename");
                      if (
                        await ask(
                          "Rename the file on disk?\n" +
                            selected.path +
                            "\n→ " +
                            name +
                            "." +
                            selected.path.split(".").pop(),
                        )
                      ) {
                        put(
                          await call("rename_file", {
                            id: selected.id,
                            confirmed: selected.path,
                            name,
                          }),
                        );
                        close();
                      }
                      return;
                    }
                    if (dialog === "Change game") {
                      const game = text("game") || "Uncategorized";
                      const targets = chosen.has(selected.id)
                        ? picked
                        : [selected];
                      await Promise.all(targets.map((c) => patch(c, { game })));
                      setIds([]);
                      close();
                      toast(
                        "Assigned " + targets.length + " clip(s) to " + game,
                      );
                      return;
                    }
                    await patch(
                      selected,
                      dialog === "Rename clip"
                        ? { title: text("title") }
                        : {
                            collections: split(text("collections")),
                            tags: split(text("tags")),
                          },
                    );
                    close();
                  }}
                >
                  {dialog === "Rename File" ? (
                    <label>
                      Filename without extension
                      <input
                        name="filename"
                        required
                        autoFocus
                        defaultValue={selected.path
                          .split("\\")
                          .pop()
                          ?.replace(/\.[^.]+$/, "")}
                      />
                    </label>
                  ) : dialog === "Rename clip" ? (
                    <label>
                      Library title
                      <input
                        name="title"
                        required
                        pattern=".*\S.*"
                        defaultValue={selected.title}
                      />
                    </label>
                  ) : dialog === "Change game" ? (
                    <>
                      {chosen.has(selected.id) && picked.length > 1 && (
                        <b>Changing {picked.length} selected clips</b>
                      )}
                      <Assignment value={selected.game} games={games} />
                    </>
                  ) : (
                    <>
                      <label>
                        Tags, comma separated
                        <input
                          name="tags"
                          defaultValue={selected.tags.join(", ")}
                        />
                      </label>
                      <label>
                        Collections, comma separated
                        <input
                          name="collections"
                          defaultValue={selected.collections.join(", ")}
                        />
                      </label>
                      <div className="row filters">
                        {collections.map((g) => (
                          <button
                            type="button"
                            key={g}
                            onClick={(e) => {
                              const input =
                                e.currentTarget.form!.elements.namedItem(
                                  "collections",
                                ) as HTMLInputElement;
                              input.value = split(input.value + "," + g).join(
                                ", ",
                              );
                            }}
                          >
                            <Plus />
                            {g}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  <button className="primary">
                    <Check /> Save
                  </button>
                </form>
              )
            )}
          </Modal>
        )
      )}
      {message && <div className="toast">{message}</div>}
    </div>
  );
}
function Chooser({
  clips,
  choose,
}: {
  clips: Clip[];
  choose: (c: Clip) => void;
}) {
  const [q, Q] = useState("");
  return (
    <>
      <input
        autoFocus
        placeholder="Find a clip"
        value={q}
        onChange={(e) => Q(e.target.value)}
      />
      <div className="chooser scroll">
        {filter(clips, "Library", { ...empty, search: q }, sorts[0])
          .slice(0, 100)
          .map((c) => (
            <button key={c.id} onClick={() => choose(c)}>
              <Film />
              <span className="ell">{c.title}</span>
              <small>{c.game}</small>
            </button>
          ))}
      </div>
    </>
  );
}
function GroupForm({
  game,
  group,
  games,
  close,
}: {
  game: boolean;
  group: string;
  games: string[];
  close: () => void;
}) {
  const { p, clips } = useData(),
    [name, N] = useState(group),
    [icon, I] = useState(p.icons[group]),
    [art, A] = useState(p.art[group]);
  const image = async (set: (s: string) => void) => {
    const path = await pick("Image");
    if (path) set(await call("image", { path }));
  };
  return (
    <>
      <label>
        Name
        <input
          disabled={!game && !!group}
          value={name}
          onChange={(e) => N(e.target.value)}
        />
      </label>
      {game && <SteamSearch name={name} choose={I} />}
      {game && group && (
        <GameMenu
          value={name === group ? "" : name}
          label="Merge into another game"
          options={games.filter((x) => x !== group)}
          set={N}
        />
      )}
      <div className="row">
        {game && (
          <button className="soft" onClick={() => image(I)}>
            {icon && <img className="glyph" src={icon} />} Choose icon
          </button>
        )}
        <button className="soft" onClick={() => image(A)}>
          {art && <img className="glyph" src={art} />} Cover artwork
        </button>
      </div>
      <button
        className="primary"
        disabled={!name.trim() || name.includes(",")}
        onClick={async () => {
          const dest = name.trim(),
            aliases = { ...p.aliases };
          if (game && aliases[dest] === "Uncategorized") delete aliases[dest];
          if (group && game && dest !== group) {
            if (
              games.includes(dest) &&
              !(await ask("Merge " + group + " into " + dest + "?"))
            )
              return;
            const affected = clips
              .filter((c) => c.game === group)
              .map((c) => ({ ...c, game: dest }));
            await call(
              "bulk",
              affected.map((c) => ({ id: c.id, game: dest })),
            );
            affected.forEach((c) => put(c, false));
            for (const k in aliases)
              if (aliases[k] === group) aliases[k] = dest;
            aliases[group] = dest;
          }
          await pref({
            aliases,
            games: game
              ? [...new Set([...p.games.filter((g) => g !== group), dest])]
              : p.games,
            collections: game
              ? p.collections
              : [...new Set([...p.collections, dest])],
            icons: { ...p.icons, [dest]: icon || p.icons[dest] },
            art: { ...p.art, [dest]: art || p.art[dest] },
          });
          close();
        }}
      >
        Save
      </button>
      {game && group && group !== "Uncategorized" && (
        <button
          className="danger"
          onClick={async () => {
            if (await removeCategory(group)) close();
          }}
        >
          Delete game category
        </button>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
boot();
