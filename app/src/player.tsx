import { queueUpload } from "./uploads";
import { defaults } from "./model";
import { Poster, Ruler } from "./editor";
import { Film, SlidersHorizontal, AudioLines } from "lucide-react";
import { enqueue, encoding, QueueButton } from "./queue";
import { examples, standard, plan } from "./presets";
import { pref } from "./store";
import { quickUpload, describe, initialPrivacy } from "./direct";
import { YouTubeSetup } from "./youtube";
import { useMixer, audible } from "./mixer";
import type { Channel } from "./model";
import { useEffect, useRef, useState } from "react";

import { listen } from "@tauri-apps/api/event";
import {
  ArrowLeft,
  Play,
  Pause,
  StepBack,
  StepForward,
  SkipBack,
  SkipForward,
  Maximize,
  Volume2,
  VolumeX,
  Scissors,
  Share2,
  CloudUpload,
  Undo2,
  Redo2,
  RotateCcw,
  FolderOpen,
  Image,
  Download,
  Copy,
  ExternalLink,
} from "lucide-react";
import {
  asset,
  call,
  put,
  patch,
  share,
  stopShare,
  isWatching,
  pause,
  useData,
  update,
  ask,
  toast,
  copy,
  data,
} from "./store";
import { Clip, clock, bytes, date, split } from "./model";
import { Select, Modal, Browse, Range } from "./ui";
import { formats, resolutions, qualities, encoders } from "./settings";
type Pair = [number, number];
function Time({
  value,
  set,
  label,
}: {
  value: number;
  set: (n: number) => void;
  label: string;
}) {
  return (
    <label>
      {label}
      <input
        key={value}
        defaultValue={clock(value, true)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const n = e.target.value
            .split(":")
            .reduce((a, v) => a * 60 + Number(v), 0);
          e.target.value = clock(value, true);
          if (Number.isFinite(n)) set(n);
        }}
      />
    </label>
  );
}
function Strip({
  c,
  duration,
  range,
  seek,
  change,
  time,
}: {
  c: Clip;
  duration: number;
  range: Pair;
  seek: (t: number) => void;
  change: (r: Pair, save?: boolean) => void;
  time: number;
}) {
  const [frames, F] = useState<string[]>([]),
    [zoom, Z] = useState(1),
    track = useRef<HTMLDivElement>(null),
    drag = useRef("");
  useEffect(() => {
    let stop = false;
    (async () => {
      for (let i = 0; i < 12 && !stop; i++) {
        while (data().min && !stop)
          await new Promise((r) => setTimeout(r, 600));
        if (stop) return;
        try {
          const src = await call("frame", {
            id: c.id,
            time: (i * duration) / 12,
          });
          if (!stop) F((a) => [...a, src]);
        } catch {
          break;
        }
      }
    })();
    return () => {
      stop = true;
    };
  }, [c.id, duration]);
  const pct = (n: number) => (100 * n) / duration + "%";
  function move(e: React.PointerEvent) {
    const rect = track.current!.getBoundingClientRect(),
      n = Math.max(
        0,
        Math.min(duration, ((e.clientX - rect.left) * duration) / rect.width),
      );
    if (drag.current === "in")
      change([Math.min(n, range[1] - 0.01), range[1]], false);
    else if (drag.current === "out")
      change([range[0], Math.max(n, range[0] + 0.01)], false);
    else if (drag.current) seek(n);
  }
  return (
    <div className="timeline">
      <div className="row">
        <b>Timeline</b>
        <span className="grow">
          {clock(range[1] - range[0], true)} selected
        </span>
        Zoom{" "}
        <Range min={1} max={8} step={0.5} title="Zoom" value={zoom} set={Z} />
      </div>
      <div className="scrub">
        <div style={{ width: 100 * zoom + "%" }}>
          <Ruler duration={duration} seek={seek} zoom={zoom} />
          <div
            ref={track}
            style={{ width: "100%" }}
            className="strip"
            onPointerDown={(e) => {
              drag.current = (e.target as HTMLElement).dataset.trim || "seek";
              e.currentTarget.setPointerCapture(e.pointerId);
              move(e);
            }}
            onPointerMove={move}
            onPointerUp={() => {
              if (drag.current !== "seek") change(range);
              drag.current = "";
            }}
            onPointerCancel={() => (drag.current = "")}
          >
            {frames.map((x, i) => (
              <img draggable={false} key={i} src={x} />
            ))}
            <div
              className="selection"
              style={{ left: pct(range[0]), width: pct(range[1] - range[0]) }}
            >
              <i data-trim="in" />
              <i data-trim="out" />
            </div>
            <div className="head" style={{ left: pct(time) }} />
          </div>
        </div>
      </div>
      <div className="row">
        <span>00:00</span>
        <div className="grow" />
        <span>{clock(duration)}</span>
      </div>
    </div>
  );
}
function Progress({ cancel = false }: { cancel?: boolean }) {
  const [value, V] = useState(0),
    start = useRef(Date.now());
  useEffect(() => {
    const off = listen<number>("progress", (e) => V(e.payload));
    return () => {
      off.then((fn) => fn());
    };
  }, []);
  return (
    <>
      <progress max={1} value={value} />
      <p>
        {Math.floor(100 * value)}% ·{" "}
        {value
          ? clock(((Date.now() - start.current) / 1000) * (1 / value - 1)) +
            " remaining"
          : "Preparing…"}
      </p>
      {cancel && <button onClick={() => call("cancel")}>Cancel export</button>}
    </>
  );
}
export function Share({ c, close }: { c: Clip; close: () => void }) {
  const { p, connected, channels } = useData();
  const [mode, set] = useState("");
  if (p.offlineMode)
    return (
      <Modal title="Offline mode" close={close}>
        <p>Turn off offline mode in Settings to share this clip.</p>
      </Modal>
    );
  if (p.nativeYoutube && mode)
    return (
      <Upload
        c={c}
        close={close}
        quick={mode === "private" || mode === "unlisted" ? mode : undefined}
      />
    );
  const sx = !p.nativeYoutube || p.provider !== "YouTube";
  return (
    <Modal title={"Share · " + c.title} close={close}>
      <p className="path">{c.path}</p>
      {c.link && (
        <button onClick={() => copy(c.link!)}>Copy YouTube link</button>
      )}
      {isWatching() && (
        <button
          onClick={() => {
            stopShare();
            close();
          }}
        >
          Stop ShareX link check
        </button>
      )}
      {sx && (
        <button
          className="primary"
          onClick={async () => {
            await share(c);
            close();
          }}
        >
          <Share2 /> Share with ShareX
        </button>
      )}
      {p.nativeYoutube && p.provider !== "ShareX" && (
        <>
          {connected && (
            <strong>
              YouTube ·{" "}
              {channels.profiles.find((x) => x.id === channels.selected)?.name}{" "}
              · {channels.selected}
            </strong>
          )}
          {connected && (
            <>
              <button onClick={() => set("private")}>
                <CloudUpload /> Upload privately to YouTube
              </button>
              <button onClick={() => set("unlisted")}>
                <CloudUpload /> Upload unlisted to YouTube
              </button>
              <small>
                Both buttons queue the clip immediately. Anyone with an unlisted
                link can watch. Check your connected channel before sharing.
              </small>
            </>
          )}
          <button onClick={() => set("options")}>
            {connected ? "YouTube upload options" : "Connect YouTube"}
          </button>
        </>
      )}
    </Modal>
  );
}
function Upload({
  c,
  close,
  quick,
}: {
  c: Clip;
  close: () => void;
  quick?: "private" | "unlisted";
}) {
  const { connected, p, channels } = useData(),
    [privacy, S] = useState<string>(quick ?? initialPrivacy(p.uploadPrivacy)),
    [title, T] = useState(c.title.replace(/ \[Uploaded\]$/, "")),
    [description, D] = useState(() => describe(c, p.descriptionTemplate)),
    [tags, G] = useState(c.tags.join(", ")),
    [thumbnail, H] = useState(""),
    [working, W] = useState(!!quick && connected),
    [link, L] = useState(c.link || ""),
    [error, ErrorMessage] = useState(""),
    started = useRef(false),
    [setup, Setup] = useState(!connected);
  async function send(direct: boolean) {
    if (!connected || !channels.selected) {
      W(false);
      ErrorMessage("Finish the active transfer first.");
      return;
    }
    W(true);

    ErrorMessage("");
    try {
      const enqueue = (op: string, args: Record<string, unknown>) =>
        queueUpload(op, { ...args, channel: channels.selected });
      if (direct && quick) await quickUpload(c, enqueue, quick, description);
      else
        await enqueue("upload", {
          id: c.id,
          privacy,
          title,
          description,
          thumbnail,
          tags: split(tags),
          confirmed: true,
        });
      toast("Queued for YouTube. Open Uploads to manage transfers.");
      close();
    } catch (e) {
      ErrorMessage(String(e));
    } finally {
      W(false);
    }
  }
  // Only an explicit quick-action click from a connected session may send.
  // Completing setup alone never uploads the pending file.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (quick && connected) void send(true);
  }, []);
  if (setup)
    return (
      <YouTubeSetup
        close={() => {
          if (!data().connected) close();
          else Setup(false);
        }}
      />
    );
  return (
    <Modal title="Upload to YouTube" close={working ? undefined : close}>
      <label>
        Upload channel
        <select
          disabled={working}
          value={channels.selected}
          onChange={async (e) =>
            update({
              channels: await call("select_channel", { id: e.target.value }),
            })
          }
        >
          {channels.profiles.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name} · {x.id}
            </option>
          ))}
        </select>
      </label>
      {working ? (
        <>
          <b className="ell">{title}</b>
          <small>Uploading · {privacy}</small>
          <Progress />
        </>
      ) : (
        <>
          <p className="path">{c.path}</p>
          <label>
            Title
            <input
              maxLength={100}
              value={title}
              onChange={(e) => T(e.target.value)}
            />
          </label>
          <label>
            Description
            {p.descriptionTemplate && (
              <button
                type="button"
                onClick={() => D(describe(c, p.descriptionTemplate))}
              >
                Restore template
              </button>
            )}
            <textarea value={description} onChange={(e) => D(e.target.value)} />
          </label>
          <label>
            Tags
            <input value={tags} onChange={(e) => G(e.target.value)} />
          </label>
          <label>
            Visibility
            <Select
              value={privacy}
              options={["private", "unlisted", "public"]}
              set={S}
            />
          </label>
          <label>
            Optional thumbnail
            <Browse value={thumbnail} set={H} kind="Image" />
          </label>
          {error && (
            <div role="alert">
              <p>Upload did not finish. {error}</p>
              <button onClick={() => Setup(true)}>Reconnect YouTube</button>
            </div>
          )}
          <button
            className="primary"
            disabled={!title.trim()}
            onClick={async () => {
              if (
                privacy !== "private" &&
                !(await ask("Upload “" + title + "” as " + privacy + "?"))
              )
                return;
              await send(false);
            }}
          >
            <CloudUpload /> Upload as {privacy}
          </button>
          <label>
            Video link
            <input
              placeholder="Paste an existing YouTube link"
              value={link}
              onChange={(e) => L(e.target.value)}
            />
          </label>
          {link && (
            <div className="row">
              <button
                onClick={() => {
                  const match = link.match(
                    /^https:\/\/(?:(?:www\.)?youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})(?:[?&#/]|$)/,
                  );
                  if (!match) return toast("Enter a valid YouTube link");
                  const url = "https://youtu.be/" + match[1];
                  patch(c, { link: url });
                  L(url);
                  toast("Video link saved");
                }}
              >
                Save link
              </button>
              <button onClick={() => copy(link)}>
                <Copy /> Copy
              </button>
              {link.startsWith("https://youtu.be/") && (
                <button onClick={() => call("browser", { url: link })}>
                  Open video
                </button>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
type Open = (c: Clip, edit?: boolean) => void;
function Export({
  mix,
  c,
  range,
  volume,
  close,
  open,
  home,
}: {
  c: Clip;
  range: Pair;
  mix: Channel[];
  volume: number;
  close: () => void;
  open: Open;
  home: () => void;
}) {
  const { p } = useData(),
    [opt, O] = useState({
      ...standard,
      name: c.title + " - Edit",
      folder: p.folder,
      format: p.format,
      resolution: p.resolution,
      quality: p.quality,
      fps: "Original",
      encoder: p.encoder,
    }),
    [fast, B] = useState(false),
    [presetName, Name] = useState(""),
    [working, W] = useState(false),
    [done, D] = useState<Clip>(),
    [upload, U] = useState(false);
  const separate = opt.streams === "split",
    gif = opt.format === "gif",
    audioOnly = opt.format === "m4a";
  const presets = [...examples, ...p.exportPresets];
  const seconds = range[1] - range[0],
    tracks = volume ? mix.filter((t) => audible(t, mix)).length : 0;
  const { videoRate, audioRate, limitBytes, size, invalid } = plan(
    opt,
    seconds,
    tracks,
  );
  const args = {
    ...opt,
    id: c.id,
    start: range[0],
    end: range[1],
    fast,
    mix,
    separate,
    volume,
    videoRate: fast ? 0 : videoRate,
    audioRate,
    limitBytes: fast ? 0 : limitBytes,
    portrait: opt.portrait === "yes",
  };
  const blocked =
    (!fast && invalid) || (audioOnly && !tracks) || !opt.name.trim();
  const field = (key: keyof typeof opt, label: string, options: string[]) => (
    <label>
      {label}
      <Select
        value={opt[key]}
        options={options}
        set={(v) => O({ ...opt, [key]: v })}
      />
    </label>
  );
  if (done)
    return upload ? (
      <Share c={done} close={() => U(false)} />
    ) : (
      <Modal title="Export complete" close={close}>
        <p className="path">{done.path}</p>
        {!done.id ? (
          <button onClick={() => copy(done.path)}>Copy output path</button>
        ) : (
          <>
            <button className="primary" onClick={() => open(done)}>
              Open clip
            </button>
            <button onClick={() => call("location", { id: done.id })}>
              <FolderOpen /> Open file location
            </button>
            <button onClick={() => U(true)}>
              <Share2 /> Share
            </button>
          </>
        )}
        <button onClick={home}>Return to library</button>
      </Modal>
    );
  return (
    <Modal title="Export clip" close={working ? undefined : close}>
      {working ? (
        <Progress cancel />
      ) : (
        <>
          <label>
            Filename
            <input
              value={opt.name}
              onChange={(e) => O({ ...opt, name: e.target.value })}
            />
          </label>
          <label>
            Destination
            <Browse
              value={opt.folder}
              set={(folder) => O({ ...opt, folder })}
            />
          </label>
          <Select
            label="Load preset"
            value=""
            options={presets.map((x) => x.title)}
            set={(title) => {
              const choice = presets.find((x) => x.title === title);
              if (choice) {
                const { title, ...settings } = choice;
                O({ ...opt, ...settings });
                B(false);
                Name("");
              }
            }}
          />
          <div className="row">
            <input
              placeholder="Preset name"
              value={presetName}
              onChange={(e) => Name(e.target.value)}
            />
            <button
              disabled={fast || blocked || !presetName.trim()}
              onClick={async () => {
                const title = presetName.trim();
                if (examples.some((p) => p.title === title))
                  return toast("Choose a different preset name");
                if (
                  p.exportPresets.some((p) => p.title === title) &&
                  !(await ask("Replace preset " + title + "?"))
                )
                  return;
                const { name, folder, ...settings } = opt;
                await pref(
                  {
                    exportPresets: [
                      ...p.exportPresets.filter((p) => p.title !== title),
                      { ...settings, title },
                    ],
                  },
                  true,
                );
                Name("");
                toast("Export preset saved");
              }}
            >
              Save preset
            </button>
          </div>
          <div className="row">
            <button
              disabled={gif || audioOnly || !!opt.limit || !!opt.portrait}
              className={fast ? "active" : "soft"}
              onClick={() => B(true)}
            >
              Fast Trim
            </button>
            <button
              className={!fast ? "active" : "soft"}
              onClick={() => B(false)}
            >
              Precise Trim
            </button>
          </div>
          {fast && <small>Keyframe cuts copy the original video stream.</small>}
          <div className="fields">
            <label>
              Format
              <Select
                value={opt.format}
                options={[...formats, "gif", "m4a"]}
                set={(format) => {
                  B(false);
                  O({ ...opt, format, limit: "", portrait: "" });
                }}
              />
            </label>
            {!fast && !gif && !audioOnly && (
              <>
                {opt.portrait ? (
                  <p>1080 × 1920 · padded</p>
                ) : (
                  field("resolution", "Resolution", resolutions)
                )}
                {field("fps", "Frame rate", ["Original", "60", "30"])}
                {!opt.video &&
                  !opt.limit &&
                  field(
                    "quality",
                    "Quality",
                    opt.format === "webm" || opt.encoder === "libx264"
                      ? qualities
                      : qualities.slice(0, -1),
                  )}
                {opt.format === "webm" ? (
                  <p>VP9 · Opus</p>
                ) : (
                  field("encoder", "Encoder", encoders)
                )}
                <label>
                  Video kbps
                  <input
                    type="number"
                    min="64"
                    max="200000"
                    disabled={!!opt.limit}
                    placeholder="Auto"
                    value={opt.limit ? Math.max(0, videoRate) : opt.video}
                    onChange={(e) => O({ ...opt, video: e.target.value })}
                  />
                </label>
              </>
            )}
            {!gif && (
              <>
                <label>
                  Audio output
                  <Select
                    value={separate ? "Separate streams" : "Stereo mix"}
                    options={["Stereo mix", "Separate streams"]}
                    set={(v) =>
                      O({
                        ...opt,
                        streams: v === "Stereo mix" ? "mix" : "split",
                      })
                    }
                  />
                </label>
                {!fast && (
                  <label>
                    Audio kbps
                    <input
                      type="number"
                      min="32"
                      max="320"
                      value={opt.audio}
                      onChange={(e) => O({ ...opt, audio: e.target.value })}
                    />
                  </label>
                )}
              </>
            )}
          </div>
          {gif ? (
            <small>Looping GIF · 480 px wide · 15 fps · silent</small>
          ) : (
            <p>
              {invalid
                ? "Check bitrate or choose a larger size preset."
                : audioOnly && !tracks
                  ? "Enable an audio track and raise volume."
                  : "Estimated size ≈ " +
                    bytes(
                      Math.round(
                        !fast && (videoRate || audioOnly)
                          ? size
                          : (c.size * seconds) / Math.max(0.01, c.duration),
                      ),
                    ) +
                    (fast || (!videoRate && !audioOnly)
                      ? " (source rate)"
                      : "")}
              {opt.limit ? " · Discord " + opt.limit + " MB maximum" : ""}
            </p>
          )}
          <small>
            {volume ? mix.filter((t) => audible(t, mix)).length : 0} of{" "}
            {mix.length} tracks included
          </small>
          <p>
            {clock(range[1] - range[0], true)} · Audio{" "}
            {volume ? Math.round(volume * 100) + "%" : "muted"}
          </p>
          <div className="row wrap">
            <QueueButton />
            <button
              disabled={blocked}
              onClick={() => {
                enqueue([{ op: "export", args }]);
                close();
              }}
            >
              Add to queue
            </button>
          </div>
          <button
            className="primary"
            disabled={blocked}
            onClick={async () => {
              if (encoding())
                return toast(
                  "An export is running. Add this clip to the queue.",
                );
              W(true);
              pause({ busy: true });
              try {
                const result = await call("export", args);
                if (result.id) {
                  put(result);
                  call("thumb", { id: result.id }).then((x) => put(x));
                }
                D(result);
              } finally {
                W(false);
                pause({ busy: false });
              }
            }}
          >
            <Download /> Export new file
          </button>
        </>
      )}
    </Modal>
  );
}
export function Player({
  cuts,
  c,
  items,
  open,
  close,
  edit,
}: {
  c: Clip;
  items: Clip[];
  cuts?: Map<string, Pair>;
  open: Open;
  close: () => void;
  edit: boolean;
}) {
  const { p } = useData(),
    video = useRef<HTMLVideoElement>(null),
    [src, S] = useState(""),
    [error, E] = useState(""),
    [editing, Edit] = useState(edit),
    [loop, Loop] = useState(false),
    [drawer, showDrawer] = useState(false),
    [time, T] = useState(0),
    [duration, D] = useState(c.duration),
    [range, R] = useState<Pair>(() => cuts?.get(c.id) ?? [0, c.duration]),
    [dialog, M] = useState(""),
    [volume, V] = useState(1),
    [mute, B] = useState(false),
    [playing, A] = useState(false),
    [speed, H] = useState(p.speed),
    [sound, L] = useState(p.volume),
    history = useRef<Pair[]>([[0, c.duration]]),
    index = useRef(0),
    mixer = useMixer(c, video, editing, sound * (mute ? 0 : volume));
  const [start, end] = editing ? range : [0, duration],
    length = end - start;
  const resumeKey = "resume:" + c.id;
  const lastSaved = useRef(-10);
  function remember(v: HTMLVideoElement, force = false) {
    if (
      editing ||
      !p.rememberPosition ||
      !v.duration ||
      (!force && Math.abs(v.currentTime - lastSaved.current) < 4)
    )
      return;
    try {
      lastSaved.current = v.currentTime;
      if (v.currentTime < 0.25 || v.ended || v.duration - v.currentTime < 0.5)
        localStorage.removeItem(resumeKey);
      else
        localStorage.setItem(
          resumeKey,
          JSON.stringify([c.stamp, v.currentTime]),
        );
    } catch {}
  }
  useEffect(() => {
    const v = video.current;
    return () => {
      if (v) remember(v, true);
    };
  }, [editing, c.id]);
  const relative = Math.max(0, Math.min(length, time - start));
  const pos = items.findIndex((x) => x.id === c.id);
  useEffect(() => {
    pause({ playing: true });
    let live = true;
    asset(c)
      .then((x) => {
        if (live) S(x);
        else call("release", { id: c.id });
      })
      .catch((e) => E(String(e)));
    if (!c.duration)
      call("thumb", { id: c.id, force: true }).then((x) => put(x));
    const v = video.current!;
    return () => {
      live = false;
      v.pause();
      v.removeAttribute("src");
      v.load();
      pause({ playing: false });
      call("release", { id: c.id });
    };
  }, []);
  function seek(n: number) {
    const t = Math.max(start, Math.min(end, n));
    if (video.current?.readyState) video.current.currentTime = t;
    T(t);
  }
  useEffect(() => {
    if (!editing || !duration || range[1] <= range[0]) return;
    const key = "starframe.trimRecovery";
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ id: c.id, stamp: c.stamp, range }),
      );
    } catch {}
    return () => {
      localStorage.removeItem(key);
    };
  }, [editing, c.id, c.stamp, range, duration]);
  function change(pair: Pair, save = true) {
    if (pair[0] < 0 || pair[1] > duration || pair[0] >= pair[1]) return;
    if (!save) video.current?.pause();
    R(pair);
    cuts?.set(c.id, pair);
    if (save && String(history.current[index.current]) !== String(pair)) {
      history.current = history.current.slice(0, index.current + 1);
      history.current.push(pair);
      index.current++;
    }
  }
  useEffect(() => {
    const v = video.current!;
    if (!editing || !length) return;
    if (v.currentTime < start || v.currentTime > end) seek(v.currentTime);
    if (!playing) return;
    let frame = 0;
    function tick() {
      if (v.currentTime >= end) {
        v.pause();
        seek(end);
        return;
      }
      if (v.currentTime < start) seek(start);
      frame = requestAnimationFrame(tick);
    }
    tick();
    return () => cancelAnimationFrame(frame);
  }, [editing, playing, start, end]);
  function step(n: number) {
    if (history.current[index.current + n]) {
      const pair = history.current[(index.current += n)];
      R(pair);
      cuts?.set(c.id, pair);
    }
  }
  function play() {
    const v = video.current!;
    if (!v.paused) {
      v.pause();
      return;
    }
    if (mixer.waiting) return;
    if (v.currentTime >= end - 0.001 || v.currentTime < start) seek(start);
    mixer.play().catch(() => E("Playback unavailable"));
  }
  function full() {
    const v = video.current!;
    if (document.fullscreenElement) document.exitFullscreen();
    else {
      v.controls = !editing;
      v.requestFullscreen().catch(() => {
        v.controls = false;
        toast("Fullscreen unavailable");
      });
      document.addEventListener("fullscreenchange", function reset() {
        if (!document.fullscreenElement) {
          v.controls = false;
          document.removeEventListener("fullscreenchange", reset);
        }
      });
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        dialog ||
        ["INPUT", "SELECT", "TEXTAREA"].includes(
          (e.target as HTMLElement).tagName,
        )
      )
        return;
      const keys = editing ? data().p.editorKeys : defaults.editorKeys;
      const k = (e.ctrlKey ? "ctrl+" : "") + e.key.toLowerCase();
      if (k === "escape") {
        if (document.fullscreenElement) return;
        editing ? Edit(false) : close();
      } else if (k === keys.play) play();
      else if (k === keys.back || k === keys.forward)
        seek(
          time +
            (k === keys.back ? -1 : 1) * (e.shiftKey ? 1 / (c.fps || 30) : 5),
        );
      else if (editing && k === keys.start) change([time, range[1]]);
      else if (editing && k === keys.end) change([range[0], time]);
      else if (editing && k === keys.undo) step(-1);
      else if (editing && k === keys.redo) step(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const frame = (d: number) => {
    video.current!.pause();
    seek(time + d / (c.fps || 30));
  };
  const onClose = () => M("");
  return (
    <div className={editing ? "player editDesk trimDesk" : "player"}>
      <div className="row top">
        <button onClick={close}>
          {editing ? <img width={23} src="/logo.svg" /> : <ArrowLeft />} Library
        </button>
        {cuts && (
          <select
            aria-label="Project clips"
            style={{ maxWidth: 220 }}
            value={c.id}
            onChange={(e) =>
              open(
                items.find((x) => x.id === e.target.value)!,
                true,
              )
            }
          >
            {items.map((x, i) => (
              <option key={x.id} value={x.id}>
                {i + 1}/{items.length} · {x.title}
              </option>
            ))}
          </select>
        )}
        <b className="grow ell">
          {cuts ? "Project · trims kept until selection changes" : c.title}
        </b>
        <button
          title="Share the original file"
          onClick={() => {
            video.current?.pause();
            M("upload");
          }}
        >
          <Share2 /> {editing ? "Share original" : "Share"}
        </button>
        <button
          className={editing ? "soft" : "primary"}
          onClick={() => {
            video.current?.pause();
            Edit(!editing);
          }}
        >
          <Scissors />
          {editing ? "Inspector" : "Edit clip"}
        </button>
        {editing && (
          <button
            className="primary renderAction"
            disabled={
              !duration || !c.tracks || c.tracks.length !== mixer.mix.length
            }
            onClick={() => {
              video.current!.pause();
              M("export");
            }}
          >
            <Download /> Export · {clock(range[1] - range[0])}
          </button>
        )}
      </div>
      <div className="work">
        {editing && (
          <>
            <nav className="toolRail">
              <button
                className={drawer ? "active" : ""}
                onClick={() => showDrawer(!drawer)}
              >
                <Film />
                Clips
              </button>
              <button
                onClick={() =>
                  document
                    .querySelector(".trimDesk .inspector")
                    ?.scrollTo({ top: 0 })
                }
              >
                <Scissors />
                Trim
              </button>
              <button
                onClick={() =>
                  document
                    .querySelector(".trimDesk .mixer")
                    ?.scrollIntoView({ block: "start" })
                }
              >
                <AudioLines />
                Audio
              </button>
              <button
                onClick={() =>
                  document
                    .querySelector(".trimDesk .inspector")
                    ?.scrollTo({ top: 99999 })
                }
              >
                <SlidersHorizontal />
                Output
              </button>
            </nav>
            {drawer && (
              <div className="clipBin scroll">
                <h2>{cuts ? "Project" : "Library"}</h2>
                {items
                  .filter((x) => !x.offline)
                  .map((x) => (
                    <button
                      className={x.id === c.id ? "active" : ""}
                      key={x.id}
                      onClick={() => open(x, true)}
                    >
                      <Poster clip={x} />
                      <span className="ell">{x.title}</span>
                    </button>
                  ))}
              </div>
            )}
          </>
        )}
        <div className="preview">
          <div className="black">
            <video
              src={src || undefined}
              ref={video}
              onDoubleClick={full}
              onClick={() => {
                if (editing || !document.fullscreenElement) play();
              }}
              onPlay={() => A(true)}
              onPause={(e) => {
                A(false);
                remember(e.currentTarget, true);
              }}
              loop={loop && !editing}
              onEnded={(e) => remember(e.currentTarget, true)}
              onError={() => {
                if (src) E("This format may need a compatible preview.");
              }}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                const n = Number.isFinite(v.duration) ? v.duration : c.duration;
                D(n);
                const initial: Pair = cuts?.get(c.id) ?? [0, n];
                R(initial);
                history.current = [initial];
                if (initial[0]) v.currentTime = initial[0];
                if (!editing && p.rememberPosition)
                  try {
                    const [stamp, t] = JSON.parse(
                      localStorage.getItem(resumeKey) || "[]",
                    );
                    if (stamp === c.stamp && t > 0 && t < n - 0.5)
                      v.currentTime = t;
                  } catch {}
                index.current = 0;
                v.volume = sound;
                v.playbackRate = speed;
                if (p.autoplay && !editing) v.play().catch(() => {});
              }}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                T(v.currentTime);
                remember(v);
                if (editing && v.currentTime >= end && !v.paused) {
                  v.pause();

                  seek(end);
                }
              }}
            />
            {error && (
              <div className="fallback center">
                <p>{error}</p>
                <button
                  className="soft"
                  onClick={async () => {
                    M("preview");
                    pause({ busy: true });
                    try {
                      const path = await call("compat", { id: c.id });
                      E("");
                      S(path);
                    } finally {
                      pause({ busy: false });
                      M("");
                    }
                  }}
                >
                  Build temporary H.264 preview
                </button>
              </div>
            )}
          </div>
          <div className="row seek">
            <span>{clock(relative, !editing)}</span>
            <Range
              title="Seek"
              value={relative}
              max={length || 1}
              step={0.001}
              set={(n) => seek(start + n)}
            />
            <span>{clock(length)}</span>
          </div>
          <div className="row controls">
            <button
              title="Previous clip"
              disabled={pos <= 0}
              onClick={() => open(items[pos - 1], editing)}
            >
              <SkipBack />
            </button>
            <button title="Previous frame" onClick={() => frame(-1)}>
              <StepBack />
            </button>
            <button
              className="primary"
              title="Play / pause"
              disabled={mixer.waiting}
              onClick={play}
            >
              {mixer.waiting ? "…" : playing ? <Pause /> : <Play />}
            </button>
            <button title="Next frame" onClick={() => frame(1)}>
              <StepForward />
            </button>
            <button
              title="Next clip"
              disabled={pos < 0 || pos >= items.length - 1}
              onClick={() => open(items[pos + 1], editing)}
            >
              <SkipForward />
            </button>
            <div className="grow" />
            <button
              title="Mute playback"
              onClick={() => {
                const n = sound ? 0 : p.volume || 1;
                L(n);
                video.current!.volume = n;
              }}
            >
              {sound ? <Volume2 /> : <VolumeX />}
            </button>
            <Range
              title="Playback volume"
              value={sound}
              set={(n) => {
                L(n);
                video.current!.volume = n;
              }}
            />
            <Select
              value={speed + "×"}
              options={[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(
                (x) => x + "×",
              )}
              set={(x) => {
                H(parseFloat(x));
                video.current!.playbackRate = parseFloat(x);
              }}
            />
            {!editing && (
              <button
                title="Loop playback"
                aria-pressed={loop}
                className={loop ? "active" : ""}
                onClick={() => Loop(!loop)}
              >
                Loop
              </button>
            )}
            <button title="Fullscreen" onClick={full}>
              <Maximize />
            </button>
          </div>
        </div>
        <section className="inspector scroll">
          {editing ? (
            <>
              <div className="row">
                <h2 className="grow">Trim</h2>
                <button
                  title="Undo"
                  disabled={!index.current}
                  onClick={() => step(-1)}
                >
                  <Undo2 />
                </button>
                <button
                  title="Redo"
                  disabled={index.current >= history.current.length - 1}
                  onClick={() => step(1)}
                >
                  <Redo2 />
                </button>
                <button
                  title="Reset"
                  onClick={() => {
                    change([0, duration]);
                    V(1);
                    B(false);
                  }}
                >
                  <RotateCcw />
                </button>
              </div>
              <div className="fields">
                <Time
                  value={range[0]}
                  set={(n) => change([n, range[1]])}
                  label={
                    "Start · " +
                    p.editorKeys.start.replace(" ", "Space").toUpperCase()
                  }
                />
                <Time
                  value={range[1]}
                  set={(n) => change([range[0], n])}
                  label={
                    "End · " +
                    p.editorKeys.end.replace(" ", "Space").toUpperCase()
                  }
                />
              </div>
              <div className="row source">
                <small>Source</small>
                <span>
                  {clock(time, true)} / {clock(duration)}
                </span>
              </div>
              {mixer.view}
              <hr />
              <label>
                Output volume · {Math.round(volume * 100)}%
                <Range title="Output volume" value={volume} max={2} set={V} />
              </label>
              <div className="row">
                <input
                  type="checkbox"
                  checked={mute}
                  onChange={() => B(!mute)}
                />
                Mute output
              </div>
            </>
          ) : (
            <>
              <h2>Clip details</h2>
              <b>{c.game}</b>
              <p>{new Date(date(c)).toLocaleString()}</p>
              <div className="fields">
                {[
                  c.width ? c.width + " × " + c.height : "—",
                  (c.fps || 0).toFixed(2) + " FPS",
                  c.codec?.toUpperCase() || "—",
                  bytes(c.size),
                ].map((v, i) => (
                  <b key={i}>{v}</b>
                ))}
              </div>
              <p>{c.tags.map((t) => "#" + t).join(" ") || "No tags"}</p>
              <p className="path">{c.path}</p>
              <button
                className="soft"
                onClick={() => call("location", { id: c.id })}
              >
                <FolderOpen /> Open file location
              </button>
            </>
          )}
          <button
            onClick={async () => {
              put(await call("thumb", { id: c.id, time, force: true }));
              toast("Library thumbnail updated");
            }}
          >
            <Image /> Use frame as thumbnail
          </button>
        </section>
      </div>
      {editing && duration > 0 && (
        <>
          <Strip {...{ c, duration, range, seek, change, time }} />
          {cuts && (
            <div className="projectReel">
              {items.map((x, i) => {
                const r = cuts.get(x.id);
                return (
                  <button
                    key={x.id}
                    title={x.title}
                    className={x.id === c.id ? "active" : ""}
                    onClick={() => open(x, true)}
                  >
                    <Poster clip={x} />
                    <span className="ell">
                      {i + 1} · {x.title}
                    </span>
                    <small>{clock(r ? r[1] - r[0] : x.duration)}</small>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
      {dialog === "export" && (
        <Export
          c={c}
          range={range}
          mix={mixer.mix}
          volume={mute ? 0 : volume}
          close={onClose}
          open={open}
          home={close}
        />
      )}
      {dialog === "upload" && <Share c={c} close={onClose} />}
      {dialog === "preview" && (
        <Modal title="Preparing preview">
          <Progress cancel />
        </Modal>
      )}
    </div>
  );
}
