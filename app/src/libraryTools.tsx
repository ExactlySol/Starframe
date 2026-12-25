import { useEffect, useRef, useState } from "react";
import { asset, call, pref, useData, toast, ask } from "./store";
import { Clip, bytes, empty, Pref } from "./model";
import { Modal } from "./ui";
type Stats = {
  games: Record<string, number>;
  original: number;
  edited: number;
  skipped: number;
  duplicates: { paths: string[]; size: number }[];
  redundant: number;
  thumbs: number;
  temporary: number;
  free: number | null;
  folder: string;
  checked: boolean;
};
export function Dashboard() {
  const [open, O] = useState(false),
    [stats, S] = useState<Stats>(),
    [working, W] = useState(false),
    [error, E] = useState("");
  async function load(detect: boolean) {
    O(true);
    W(true);
    E("");
    try {
      S(await call("dashboard", { detect }));
    } catch (e) {
      E(String(e));
    } finally {
      W(false);
    }
  }
  return (
    <>
      <button className="soft" onClick={() => load(false)}>
        Storage usage dashboard
      </button>
      {open && (
        <Modal title="Storage usage" close={() => O(false)}>
          {error && <p role="alert">{error}</p>}
          {stats && (
            <>
              <h2>{bytes(stats.original + stats.edited)} indexed online</h2>
              <div className="storageGrid">
                {Object.entries({
                  "Original recordings": stats.original,
                  "Edited clips": stats.edited,
                  "Thumbnail cache": stats.thumbs,
                  "Temporary files": stats.temporary,
                }).map(([k, v]) => (
                  <div key={k}>
                    {k}
                    <b>{bytes(v)}</b>
                  </div>
                ))}
              </div>
              <small className="path">
                {stats.free === null
                  ? "Drive unavailable"
                  : bytes(stats.free) + " available"}{" "}
                · {stats.folder}
              </small>
              <small>
                Temporary totals cover the cache and default export folder.
                Offline or skipped files · {stats.skipped}
              </small>
              <button disabled={working} onClick={() => load(true)}>
                Check for duplicates
              </button>
              {stats.checked && (
                <>
                  <b>
                    {stats.duplicates.length} identical groups ·{" "}
                    {bytes(stats.redundant)} in extra copies
                  </b>
                  {stats.duplicates.map((g) => (
                    <div className="duplicateGroup" key={g.paths[0]}>
                      <b>{bytes(g.size)} per file</b>
                      {g.paths.map((file) => (
                        <p className="path" key={file}>
                          {file}
                        </p>
                      ))}
                    </div>
                  ))}
                </>
              )}
              <small>
                Checks same-size files by content. All copies stay on disk.
              </small>
              <h2>By game</h2>
              {Object.entries(stats.games)
                .sort((a, b) => b[1] - a[1])
                .map(([g, v]) => (
                  <div className="row" key={g}>
                    <span className="grow ell">{g}</span>
                    {bytes(v)}
                  </div>
                ))}
            </>
          )}
          {working && <p>Reading local files…</p>}
        </Modal>
      )}
    </>
  );
}
type Rule = Pref["rules"][number];
export function Rules({
  filters,
  apply,
}: {
  filters: typeof empty;
  apply: (r: Rule) => void;
}) {
  const { p } = useData(),
    [name, N] = useState("");
  async function save(smart: boolean) {
    const title = name.trim();
    if (!title) return;
    if (
      p.rules.some((r) => r.name === title) &&
      !(await ask("Replace " + title + "?"))
    )
      return;
    await pref(
      {
        rules: [
          ...p.rules.filter((r) => r.name !== title),
          { name: title, smart, sort: p.sort, filters },
        ],
      },
      true,
    );
    N("");
    toast(smart ? "Smart collection saved" : "Filter preset saved");
  }
  return (
    <details className="savedRules">
      <summary>Saved filters & smart collections</summary>
      <div className="row wrap">
        <input
          aria-label="Filter name"
          placeholder="Name these filters"
          value={name}
          onChange={(e) => N(e.target.value)}
        />
        <button disabled={!name.trim()} onClick={() => save(false)}>
          Save preset
        </button>
        <button disabled={!name.trim()} onClick={() => save(true)}>
          Save smart collection
        </button>
      </div>
      <small>
        Uses the filters above across your library. Smart collections also
        appear in Collections and update as clips change.
      </small>
      {p.rules.map((r) => (
        <div className="row" key={r.name}>
          <button className="ell" onClick={() => apply(r)}>
            {r.name}
          </button>
          <small>{r.smart ? "Smart collection" : "Preset"}</small>
          <button
            onClick={async () => {
              if (await ask("Remove saved filters for " + r.name + "?"))
                await pref({ rules: p.rules.filter((x) => x !== r) });
            }}
          >
            Remove
          </button>
        </div>
      ))}
    </details>
  );
}
let stopCurrent: (() => void) | undefined;
export function Preview({ clip }: { clip: Clip }) {
  const { p, min } = useData(),
    ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const parent = ref.current?.parentElement;
    if (
      !parent ||
      !p.hoverPreview ||
      p.low ||
      min ||
      clip.offline ||
      clip.error
    )
      return;
    let timer = 0,
      key = "",
      video: HTMLVideoElement | undefined;
    function stop() {
      clearTimeout(timer);
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
        video.remove();
        video = undefined;
      }
      if (key) {
        void call("release", { id: key });
        key = "";
      }
      if (stopCurrent === stop) stopCurrent = undefined;
    }
    function enter() {
      stopCurrent?.();
      stopCurrent = stop;
      timer = window.setTimeout(async () => {
        const hover = crypto.randomUUID(),
          id = "hover:" + hover;
        key = id;
        try {
          const src = await call<string>("asset", { id: clip.id, hover });
          if (key !== id) {
            void call("release", { id });
            return;
          }
          video = document.createElement("video");
          video.muted = true;
          video.loop = true;
          video.playsInline = true;
          video.className = "hoverClip";
          video.src = src;
          parent!.appendChild(video);
          await video.play();
        } catch {
          if (key === id) stop();
        }
      }, 450);
    }
    parent.addEventListener("mouseenter", enter);
    parent.addEventListener("mouseleave", stop);
    return () => {
      stop();
      parent.removeEventListener("mouseenter", enter);
      parent.removeEventListener("mouseleave", stop);
    };
  }, [clip.id, clip.offline, clip.error, p.hoverPreview, p.low, min]);
  return <span ref={ref} hidden />;
}
export function GameCover({ clip }: { clip: Clip }) {
  const [src, S] = useState("");
  useEffect(() => {
    let live = true;
    asset(clip, true)
      .then((url) => {
        if (live) S(url);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [clip.id, clip.thumb, clip.rev]);
  return src ? (
    <img className="gameCover" src={src} loading="lazy" alt="" />
  ) : null;
}
