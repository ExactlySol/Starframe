import { Poster, Ruler } from "./editor";
import {
  Crop,
  SlidersHorizontal,
  Settings2,
  Film,
  Type,
  Layers,
  Music,
  Scissors,
  Undo2,
  ZoomIn,
  ZoomOut,
  Play,
  Pause,
} from "lucide-react";
import { enqueue, encoding, QueueButton } from "./queue";
import { useStudio, Tools, Stage, Lanes, prepareLayers } from "./layers";
import { useState, useRef, useEffect } from "react";
import { Clip, Draft, Part, clock } from "./model";
import { useData, call, ask, data, pref, put, pick, retry } from "./store";
import { move } from "./custom";
import { Select } from "./ui";
export const marker = "unfinishedSequence";
export async function persist(d: Draft) {
  await pref(
    { sequences: [d, ...data().p.sequences.filter((v) => v.id !== d.id)] },
    true,
  );
}
export async function createSequence(
  clips: Clip[],
  cuts?: Map<string, [number, number]>,
) {
  const parts: Part[] = [];
  for (const c of clips) {
    if (c.offline) throw Error("Reconnect " + c.title + " first.");
    const [start, end] = cuts?.get(c.id) ?? [
      0,
      c.duration || (await call("metadata", { id: c.id })).duration,
    ];
    if (!end) throw Error("Missing duration for " + c.title);
    parts.push({ id: c.id, start, end });
  }
  const draft = {
    id: crypto.randomUUID(),
    name: clips[0].title + " edit",
    parts,
    shape: "Landscape",
    fill: false,
    modified: Date.now(),
  };
  await persist(draft);
  return draft.id;
}
export function DraftList({ open }: { open: (id: string) => void }) {
  const { p } = useData();
  return (
    <>
      <p>
        Start a sequence from a clip or a selection in the library. Changes save
        automatically.
      </p>
      {p.sequences.map((d) => (
        <div className="row" key={d.id}>
          <button className="grow" onClick={() => open(d.id)}>
            <span className="ell">{d.name || "Untitled"}</span> ·{" "}
            {d.parts.length} clips
          </button>
          <button
            onClick={async () => {
              if (
                await ask(
                  "Delete this draft? Original recordings stay in place.",
                )
              ) {
                await pref(
                  {
                    sequences: data().p.sequences.filter((v) => v.id !== d.id),
                  },
                  true,
                );
                if (localStorage.getItem(marker) === d.id)
                  localStorage.removeItem(marker);
              }
            }}
          >
            Delete
          </button>
        </div>
      ))}
    </>
  );
}
const length = (p: Part) => (p.end - p.start) / (p.speed || 1);
export function Sequence({
  draft,
  close,
}: {
  draft: Draft;
  close: () => void;
}) {
  const { clips, p } = useData(),
    [d, D] = useState(draft),
    [at, A] = useState(0),
    [time, T] = useState(0),
    [src, S] = useState(""),
    [busy, B] = useState(""),
    [status, H] = useState("Saved"),
    [query, Q] = useState(""),
    [bin, setBin] = useState(false),
    [zoom, Z] = useState(1),
    [playing, setPlaying] = useState(false),
    [error, E] = useState(""),
    [done, F] = useState<Clip>(),
    autoPlay = useRef(false),
    video = useRef<HTMLVideoElement>(null),
    revision = useRef(0),
    undo = useRef<Draft[]>([]),
    drag = useRef(-1);
  const part = d.parts[at],
    total = d.parts.reduce((n, x) => n + length(x), 0);
  const offset = (i: number) =>
    d.parts.slice(0, i).reduce((n, x) => n + length(x), 0);
  const byId = new Map(clips.map((x) => [x.id, x]));
  useEffect(() => {
    localStorage.setItem(marker, d.id);
    return () => {
      void call("release", { id: d.id });
    };
  }, []);
  function seek(n: number) {
    n = Math.max(0, Math.min(n, total));
    T(n);
    if (video.current) video.current.currentTime = n;
    const i = d.parts.findIndex((_, i) => offset(i + 1) > n);
    A(i < 0 ? d.parts.length - 1 : i);
  }
  async function save(next: Draft) {
    const r = ++revision.current;
    H("Saving…");
    try {
      await persist(next);
      if (r === revision.current) H("Saved");
      return r === revision.current;
    } catch {
      H("Save failed");
      return false;
    }
  }
  function change(patch: Partial<Draft>, index = at, record = true) {
    if (record) {
      undo.current.push(d);
      if (undo.current.length > 60) undo.current.shift();
    }
    const next = { ...d, ...patch, modified: Date.now() };
    if (
      patch.parts ||
      patch.shape ||
      patch.fill !== undefined ||
      patch.layers ||
      patch.ratio
    ) {
      S("");
      void call("release", { id: d.id });
      A(index);
      if (
        (patch.parts &&
          (index !== at ||
            patch.parts[index]?.id !== part.id ||
            patch.parts[index]?.speed !== part.speed)) ||
        (patch.parts && patch.parts.length !== d.parts.length)
      )
        T(next.parts.slice(0, index).reduce((n, x) => n + length(x), 0));
    }
    D(next);
    F(undefined);
    E("");
    void save(next);
  }
  function reorder(i: number, j: number) {
    if (i >= 0 && j >= 0 && j < d.parts.length && i !== j)
      change({ parts: move(d.parts, i, j) }, j);
  }
  const cut = part.start + (time - offset(at)) * (part.speed || 1);
  const studio = useStudio(d, change, at, time, total, seek);
  useEffect(() => {
    if (src && studio.cropMode) {
      S("");
      void call("release", { id: d.id });
    }
  }, [studio.cropMode]);
  async function render(preview: boolean, queue = false, play = false) {
    autoPlay.current = play;
    if (!queue && encoding()) {
      E("An export is running. Queue this project or wait for it to finish.");
      return;
    }
    const folder = preview ? p.cache : await pick("folder");
    if (!folder) return;
    B(preview ? "Rendering preview" : "Exporting");
    E("");
    F(undefined);
    try {
      if (!(await save(d))) return;
      if (preview) {
        studio.C(false);
        if (studio.tab === "Crop") studio.Tab("Sequence");
        S("");
        await call("release", { id: d.id });
      }
      const args = {
        ...d,
        layers: await prepareLayers(d),
        folder,
        preview,
      };
      if (queue) {
        enqueue([{ op: "sequence", args }]);
        return;
      }
      const result = await call("sequence", args);
      if (preview) S(result);
      else {
        put(result);
        retry();
        F(result);
      }
    } catch (e) {
      E(String(e));
    } finally {
      B("");
    }
  }
  return (
    <div className="player sequence editDesk">
      <div className="row top">
        <button
          disabled={!!busy}
          onClick={async () => {
            if (await save(d)) {
              localStorage.removeItem(marker);
              close();
            }
          }}
        >
          <img width={23} src="/logo.svg" /> ← Library
        </button>
        <input
          className="grow"
          aria-label="Draft name"
          disabled={!!busy}
          value={d.name}
          onChange={(e) => change({ name: e.target.value })}
        />
        <small>{status}</small>
        <button disabled={!!busy} onClick={() => save(d)}>
          Save draft
        </button>
        <button disabled={!!busy} className="soft" onClick={() => render(true)}>
          Render preview
        </button>
        <button
          disabled={!!busy || !d.name.trim()}
          className="primary renderAction"
          onClick={() => render(false)}
        >
          Render video
        </button>
        <button
          disabled={!!busy || !d.name.trim()}
          onClick={() => render(false, true)}
        >
          Queue MP4
        </button>
        <QueueButton />
      </div>
      <div className="work">
        <nav className="toolRail">
          <button
            disabled={!!busy}
            className={bin ? "active" : ""}
            onClick={() => setBin(!bin)}
          >
            <Film />
            Library
          </button>
          <button
            disabled={!!busy}
            onClick={() => {
              studio.C(false);
              studio.add("text");
            }}
          >
            <Type />
            Text
          </button>
          <button
            disabled={!!busy}
            onClick={() => {
              studio.C(false);
              studio.Tab("Layers");
            }}
          >
            <Layers />
            Elements
          </button>
          <button
            disabled={!!busy}
            onClick={() => {
              studio.C(false);
              studio.Tab("SFX");
            }}
          >
            <Music />
            Audio
          </button>
        </nav>
        {bin && (
          <fieldset disabled={!!busy} className="clipBin scroll">
            {" "}
            <h2>Add clip</h2>
            <input
              placeholder="Search recordings"
              value={query}
              onChange={(e) => Q(e.target.value)}
            />
            {clips
              .filter(
                (c) =>
                  !c.offline &&
                  c.duration &&
                  c.title.toLowerCase().includes(query.toLowerCase()),
              )
              .slice(0, 25)
              .map((c) => (
                <button
                  className="binClip"
                  key={c.id}
                  onClick={() =>
                    change(
                      {
                        parts: [
                          ...d.parts,
                          { id: c.id, start: 0, end: c.duration },
                        ],
                      },
                      d.parts.length,
                    )
                  }
                >
                  <Poster clip={c} />
                  <span className="ell">＋ {c.title}</span>
                </button>
              ))}
          </fieldset>
        )}
        <div className="preview">
          <div className="black">
            {src ? (
              <video
                ref={video}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                controls
                src={src}
                onLoadedMetadata={() => {
                  seek(time);
                  if (autoPlay.current) {
                    autoPlay.current = false;
                    void video.current?.play().catch(() => {});
                  }
                }}
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  T(t);
                  const i = d.parts.findIndex((_, j) => offset(j + 1) > t);
                  if (i >= 0) A(i);
                }}
              />
            ) : (
              <Stage s={studio} sourceTime={cut} />
            )}
          </div>
          {busy && (
            <button onClick={() => call("cancel")}>{busy} · Cancel</button>
          )}
          {error && <p className="danger">{error}</p>}
          {done && (
            <button onClick={() => call("location", { id: done.id })}>
              Open exported file location
            </button>
          )}
        </div>
        <fieldset disabled={!!busy} className="inspector scroll">
          <Tools s={studio} externalTabs />
          {studio.tab === "Sequence" && (
            <>
              <h2>Sequence</h2>
              <Select
                value={d.shape}
                options={["Landscape", "Vertical", "Square", "4:3", "Custom"]}
                set={(shape) => change({ shape })}
              />
              {d.shape === "Custom" && (
                <label>
                  Width / height
                  <input
                    type="number"
                    min=".25"
                    max="4"
                    step=".01"
                    value={d.ratio || 1}
                    onChange={(e) =>
                      change({
                        ratio: Math.max(0.25, Math.min(4, +e.target.value)),
                      })
                    }
                  />
                </label>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={d.fill}
                  onChange={() => change({ fill: !d.fill })}
                />{" "}
                Center crop to fill
              </label>
              <small>MP4 · 30 fps · stereo</small>
              <h2>Segment {at + 1}</h2>
              <span>{byId.get(part.id)?.title || "Unavailable"}</span>
              <small>
                {clock(part.start, true)} – {clock(part.end, true)}
              </small>
              <div className="row">
                <button disabled={!at} onClick={() => reorder(at, at - 1)}>
                  ← Earlier
                </button>
                <button
                  disabled={at === d.parts.length - 1}
                  onClick={() => reorder(at, at + 1)}
                >
                  Later →
                </button>
              </div>
              <button
                disabled={d.parts.length === 1}
                onClick={() =>
                  change(
                    { parts: d.parts.filter((_, i) => i !== at) },
                    Math.min(at, d.parts.length - 2),
                  )
                }
              >
                Remove segment
              </button>
            </>
          )}
        </fieldset>
        <nav className="toolRail rightRail">
          {(["Sequence", "Crop", "Adjust", "Layers", "SFX"] as const).map(
            (v, i) => {
              const Icon = [Settings2, Crop, SlidersHorizontal, Layers, Music][
                i
              ];
              return (
                <button
                  key={v}
                  disabled={!!busy}
                  className={studio.tab === v ? "active" : ""}
                  onClick={() => {
                    studio.Tab(v);
                    studio.C(v === "Crop");
                  }}
                >
                  <Icon />
                  {v}
                </button>
              );
            },
          )}
        </nav>
      </div>
      <div className="row editTransport">
        <button
          title={src ? "Play or pause" : "Render preview to play"}
          disabled={!!busy}
          onClick={() => {
            if (!src) {
              void render(true, false, true);
              return;
            }
            const v = video.current;
            if (v?.paused) void v.play();
            else v?.pause();
          }}
        >
          {playing && src ? <Pause /> : <Play />}
        </button>
        <b>
          {clock(time, true)} / {clock(total, true)}
        </b>
        <input
          className="grow"
          aria-label="Sequence playhead"
          type="range"
          min={0}
          max={total}
          step={0.001}
          value={Math.min(time, total)}
          onChange={(e) => seek(+e.target.value)}
        />
        <button
          disabled={!!busy || cut - part.start < 0.05 || part.end - cut < 0.05}
          onClick={() => {
            const parts = d.parts.slice();
            parts.splice(
              at,
              1,
              { ...part, end: cut, fadeOut: 0 },
              { ...part, start: cut, fadeIn: 0 },
            );
            change({ parts }, at + 1);
          }}
        >
          <Scissors /> Split at playhead
        </button>
        <button
          disabled={!!busy || !undo.current.length}
          onClick={() => change(undo.current.pop()!, 0, false)}
        >
          <Undo2 /> Undo
        </button>
        <button
          title="Zoom out"
          disabled={zoom === 1}
          onClick={() => Z(zoom / 2)}
        >
          <ZoomOut />
        </button>
        <button
          title="Zoom in"
          disabled={zoom === 8}
          onClick={() => Z(zoom * 2)}
        >
          <ZoomIn />
        </button>
      </div>
      <div className="trackScroll">
        <div className="trackSurface" style={{ width: 100 * zoom + "%" }}>
          <Ruler duration={total} seek={seek} zoom={zoom} />
          <div className="head" style={{ left: (time / total) * 100 + "%" }} />
          {!busy && <Lanes s={studio} />}
          <div className="row sequenceRail">
            {d.parts.map((x, i) => (
              <button
                key={i}
                disabled={!!busy}
                className={i === at ? "active" : ""}
                style={{ width: (100 * length(x)) / total + "%" }}
                title={byId.get(x.id)?.title}
                onClick={() => seek(offset(i) + 0.001)}
                onPointerDown={(e) => {
                  drag.current = i;
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerUp={(e) => {
                  const el = document
                    .elementFromPoint(e.clientX, e.clientY)
                    ?.closest<HTMLElement>("[data-part]");
                  if (el) reorder(drag.current, Number(el.dataset.part));
                  drag.current = -1;
                }}
                data-part={i}
              >
                <Poster clip={byId.get(x.id)} />
                <span className="ell">
                  {byId.get(x.id)?.title || "Missing"}
                </span>
                <small>{clock(length(x), true)}</small>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
