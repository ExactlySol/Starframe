import { useState, useRef, useEffect } from "react";
import { neutral, Part, Clip, Draft, Layer, Rect, Sound, clock } from "./model";
import { call, pick, pref, useData, data } from "./store";
import { Select } from "./ui";
import { move } from "./custom";
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(x, b));
const full = { x: 0, y: 0, w: 1, h: 1 };
export function dimensions(d: Draft) {
  if (d.shape === "Custom") {
    const r = clamp(d.ratio || 1, 0.25, 4);
    return [
      2 * Math.round(960 * Math.min(1, r)),
      2 * Math.round(960 / Math.max(1, r)),
    ];
  }
  return d.shape === "Vertical"
    ? [1080, 1920]
    : d.shape === "Square"
      ? [1080, 1080]
      : d.shape === "4:3"
        ? [1440, 1080]
        : [1920, 1080];
}
function bitmap(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(Error("Cannot read image"));
    im.src = src;
  });
}
async function graphic(l: Layer, w: number) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  canvas.width = Math.round(w * l.width);
  if (l.kind === "text") {
    const lines = l.name.split("\n"),
      pad = 10;
    const height = Math.ceil(lines.length * l.size * 1.3 + pad * 2);
    if (height > 8192)
      throw Error("Reduce the number of lines or the font size");
    canvas.height = height;
    if (l.box) {
      ctx.fillStyle = l.background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.font = "bold " + l.size + 'px "' + l.font + '"';
    ctx.textAlign = l.align;
    ctx.textBaseline = "top";
    ctx.fillStyle = l.color;
    ctx.lineWidth = Math.max(2, l.size / 14);
    ctx.lineJoin = "round";
    if (l.shadow) {
      ctx.shadowBlur = 5;
      ctx.shadowColor = "#000";
      ctx.shadowOffsetX = 3;
      ctx.shadowOffsetY = 3;
    }
    const x =
      l.align === "left"
        ? pad
        : l.align === "center"
          ? canvas.width / 2
          : canvas.width - pad;
    lines.forEach((line, i) => {
      const args: [string, number, number, number] = [
        line,
        x,
        pad + i * l.size * 1.3,
        canvas.width - 2 * pad,
      ];
      if (l.outline) ctx.strokeText(...args);
      ctx.fillText(...args);
    });
  } else {
    const im = await bitmap(await call("image", { path: l.path }));
    const height = Math.max(
      1,
      Math.round((canvas.width * im.height) / im.width),
    );
    if (height > 8192) throw Error("Reduce image width");
    canvas.height = height;
    ctx.drawImage(im, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}
export async function prepareLayers(d: Draft) {
  const [w] = dimensions(d);
  return Promise.all(
    (d.layers || []).map(async (l) =>
      l.enabled && (l.kind === "text" || l.kind === "image")
        ? { ...l, png: (await graphic(l, w)).toDataURL().split(",")[1] }
        : l,
    ),
  );
}
let audio: AudioContext | undefined, playing: AudioBufferSourceNode | undefined;
async function listen(path: string, offset = 0, length = 30, gain = 1) {
  playing?.stop();
  const ctx = (audio ??= new AudioContext());
  await ctx.resume();
  const wav = atob(await call("sound", { path, listen: true, offset, length }));
  const node = ctx.createBufferSource();
  node.buffer = await ctx.decodeAudioData(
    Uint8Array.from(wav, (c) => c.charCodeAt(0)).buffer,
  );
  const volume = ctx.createGain();
  volume.gain.value = gain;
  node.connect(volume).connect(ctx.destination);
  node.start();
  playing = node;
}
export type Studio = ReturnType<typeof useStudio>;
export function useStudio(
  d: Draft,
  change: (patch: Partial<Draft>, index?: number, record?: boolean) => void,
  at: number,
  time: number,
  total: number,
  seek: (t: number) => void,
) {
  const [key, K] = useState(""),
    [cropMode, C] = useState(false),
    [ratio, Ratio] = useState("Free"),
    [tab, Tab] = useState("Sequence");
  const layers = d.layers || [],
    layer = layers.find((l) => l.key === key),
    part = d.parts[at],
    crop = part.crop || full;

  function select(l: Layer) {
    K(l.key);
    C(false);
    Tab("Layers");
    if (time < l.start || time >= l.start + l.length) seek(l.start);
  }
  function update(patch: Partial<Layer>) {
    change({
      layers: layers.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    });
  }
  function add(
    kind: Layer["kind"],
    source?: Sound | Clip | string,
    start = time,
  ) {
    const file = typeof source === "string" ? undefined : source;
    const duration = file?.duration || total;
    start = clamp(start, 0, Math.max(0, total - 0.1));
    const l: Layer = {
      key: crypto.randomUUID(),
      kind,
      name: file
        ? "title" in file
          ? file.title
          : file.name
        : kind === "text"
          ? "Your text"
          : mask(kind)
            ? kind
            : "Image",
      height: 0.22,
      source: file?.id || "",
      path: typeof source === "string" ? source : file?.path || "",
      duration,
      start,
      offset: 0,
      length: Math.min(duration, total - start),
      enabled: true,
      mute: kind === "video",
      solo: false,
      gain: 1,
      x: 0.1,
      y: 0.1,
      width: kind === "text" ? 0.8 : 0.35,
      opacity: 1,
      font: "Segoe UI",
      size: 64,
      color: "#ffffff",
      background: "#090b14",
      box: false,
      outline: true,
      shadow: false,
      align: "center",
    };
    change({ layers: [...layers, l] });
    select(l);
  }
  function setCrop(rect?: Rect) {
    change(
      { parts: d.parts.map((x, i) => (i === at ? { ...x, crop: rect } : x)) },
      at,
    );
  }
  useEffect(
    () => () => {
      playing?.stop();
    },
    [],
  );
  return {
    layers,
    layer,
    part,
    crop,
    key,
    cropMode,
    C,
    tab,
    Tab,
    ratio,
    Ratio,
    setCrop,
    add,
    select,
    update,
    d,
    change,
    time,
    total,
    seek,
    at,
  };
}
const frames = new Map<string, Promise<HTMLImageElement>>();
function frame(id: string, t: number) {
  const key = id + ":" + t.toFixed(3);
  if (!frames.has(key)) {
    if (frames.size >= 12) frames.delete(frames.keys().next().value!);
    frames.set(
      key,
      call("frame", { id, time: t, large: true })
        .then(bitmap)
        .catch((e) => {
          frames.delete(key);
          throw e;
        }),
    );
  }
  return frames.get(key)!;
}
const mask = (kind: string) => ["blur", "pixelate", "cover"].includes(kind);
export function Stage({ s, sourceTime }: { s: Studio; sourceTime: number }) {
  const ref = useRef<HTMLCanvasElement>(null),
    [error, E] = useState("");
  const { d, part, layer, cropMode, crop, time } = s;
  const clip = useData().clips.find((c) => c.id === part.id);
  const [w, h] = cropMode
    ? [clip?.width || 1280, clip?.height || 720]
    : dimensions(d);
  const drag = useRef<
    { x: number; y: number; rect: Rect; resize: boolean } | undefined
  >(undefined);
  const [pending, P] = useState<Rect>();
  const box = pending || crop;
  useEffect(() => {
    let live = true;
    const paint = async () => {
      const im = await frame(part.id, Math.min(part.end - 0.035, sourceTime));
      if (!live) return;
      const canvas = ref.current!,
        ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "black";
      ctx.fillRect(0, 0, w, h);
      if (cropMode) {
        ctx.drawImage(im, 0, 0, w, h);
        const { x, y, w: a, h: b } = box;
        ctx.fillStyle = "#0009";
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.rect(x * w, y * h, a * w, b * h);
        ctx.fill("evenodd");
        ctx.strokeStyle = "#c084fc";
        ctx.lineWidth = w / 300;
        ctx.strokeRect(x * w, y * h, a * w, b * h);
        ctx.fillStyle = "#fff";
        ctx.fillRect(
          (x + a) * w - w * 0.025,
          (y + b) * h - w * 0.025,
          w * 0.025,
          w * 0.025,
        );
      } else {
        const sw = im.width * crop.w,
          sh = im.height * crop.h,
          scale = (d.fill ? Math.max : Math.min)(w / sw, h / sh);
        ctx.drawImage(
          im,
          im.width * crop.x,
          im.height * crop.y,
          sw,
          sh,
          (w - sw * scale) / 2,
          (h - sh * scale) / 2,
          sw * scale,
          sh * scale,
        );
        if (part.grade) {
          const g = { ...neutral, ...part.grade },
            frameData = ctx.getImageData(0, 0, w, h),
            pixels = frameData.data;
          const gain = 2 ** g.exposure * g.contrast,
            bias = 255 * g.brightness + 128 * (1 - g.contrast);
          for (let i = 0; i < pixels.length; i += 4) {
            const gray =
              (0.2126 * pixels[i] +
                0.7152 * pixels[i + 1] +
                0.0722 * pixels[i + 2]) *
              (1 - g.saturation);
            for (let j = 0; j < 3; j++) {
              const channel = clamp(
                gray + pixels[i + j] * g.saturation,
                0,
                255,
              );
              pixels[i + j] =
                channel * gain * (1 + (1 - j) * g.temperature * 0.35) + bias;
            }
          }
          ctx.putImageData(frameData, 0, 0);
        }
        const elapsed = (sourceTime - part.start) / (part.speed || 1),
          remaining = (part.end - sourceTime) / (part.speed || 1);
        if (part.fadeIn || part.fadeOut) {
          ctx.globalAlpha =
            1 -
            clamp(
              Math.min(
                part.fadeIn ? elapsed / part.fadeIn : 1,
                part.fadeOut ? remaining / part.fadeOut : 1,
              ),
            );
          ctx.fillStyle = "black";
          ctx.fillRect(0, 0, w, h);
          ctx.globalAlpha = 1;
        }
        for (const l of s.layers) {
          if (
            !l.enabled ||
            l.kind === "audio" ||
            time < l.start ||
            time >= l.start + l.length
          )
            continue;
          if (mask(l.kind)) {
            const x = Math.round(
                (layer === l && pending ? pending.x : l.x) * w,
              ),
              y = Math.round((layer === l && pending ? pending.y : l.y) * h);
            const width = Math.min(w - x, Math.round(l.width * w)),
              height = Math.min(h - y, Math.round((l.height ?? 0.22) * h));
            if (width < 1 || height < 1) continue;
            ctx.save();
            ctx.beginPath();
            ctx.rect(x, y, width, height);
            ctx.clip();
            if (l.kind === "cover") {
              ctx.fillStyle = l.background;
              ctx.fillRect(x, y, width, height);
            } else if (l.kind === "blur") {
              ctx.filter = "blur(12px)";
              ctx.drawImage(ctx.canvas, 0, 0);
            } else {
              const small = document.createElement("canvas");
              small.width = Math.max(1, Math.floor(width / 18));
              small.height = Math.max(1, Math.floor(height / 18));
              small
                .getContext("2d")!
                .drawImage(
                  ctx.canvas,
                  x,
                  y,
                  width,
                  height,
                  0,
                  0,
                  small.width,
                  small.height,
                );
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(small, x, y, width, height);
            }
            ctx.restore();
            continue;
          }
          const image =
            l.kind === "video"
              ? await frame(l.source, l.offset + time - l.start)
              : await graphic(l, w);
          if (!live) return;
          ctx.globalAlpha = l.opacity;
          ctx.drawImage(
            image,
            (layer === l && pending ? pending.x : l.x) * w,
            (layer === l && pending ? pending.y : l.y) * h,
            w * l.width,
            (w * l.width * image.height) / image.width,
          );
          ctx.globalAlpha = 1;
        }
      }
      E("");
    };
    const timer = setTimeout(
      () => paint().catch((e) => live && E(String(e))),
      35,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [d, time, sourceTime, cropMode, pending, layer, w, h]);
  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) / r.width,
      y: (e.clientY - r.top) / r.height,
    };
  }
  return (
    <>
      {error && <span className="stageError">{error}</span>}
      <canvas
        className="stage"
        width={w}
        height={h}
        ref={ref}
        onPointerDown={(e) => {
          if (!cropMode && (!layer || layer.kind === "audio")) return;
          const { x, y } = point(e);
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            x,
            y,
            rect: cropMode ? crop : { x: layer!.x, y: layer!.y, w: 0, h: 0 },
            resize:
              cropMode &&
              Math.abs(x - crop.x - crop.w) < 0.055 &&
              Math.abs(y - crop.y - crop.h) < 0.09,
          };
        }}
        onPointerMove={(e) => {
          const g = drag.current;
          if (!g) return;
          const p = point(e),
            dx = p.x - g.x,
            dy = p.y - g.y,
            r = g.rect;
          if (!g.resize)
            P({
              ...r,
              x: clamp(r.x + dx, 0, Math.min(0.95, 1 - r.w)),
              y: clamp(r.y + dy, 0, Math.min(0.95, 1 - r.h)),
            });
          else {
            const k = (aspect(s.ratio, d) * h) / w;
            const width = clamp(
              r.w + dx,
              0.05,
              Math.min(1 - r.x, k ? (1 - r.y) * k : 1),
            );
            P({
              ...r,
              w: width,
              h: k ? width / k : clamp(r.h + dy, 0.05, 1 - r.y),
            });
          }
        }}
        onPointerCancel={() => {
          drag.current = undefined;
          P(undefined);
        }}
        onPointerUp={() => {
          if (pending) {
            if (cropMode) s.setCrop(pending);
            else s.update({ x: pending.x, y: pending.y });
          }
          drag.current = undefined;
          P(undefined);
        }}
      />
    </>
  );
}
function aspect(value: string, d: Draft) {
  return value === "Free"
    ? 0
    : value === "Custom"
      ? d.ratio || 1
      : value === "16:9"
        ? 16 / 9
        : value === "9:16"
          ? 9 / 16
          : value === "4:3"
            ? 4 / 3
            : 1;
}

function number(
  label: string,
  value: number,
  max: number,
  set: (n: number) => void,
  min = 0,
  step = 0.01,
) {
  return (
    <label className="numeric">
      {label}
      <input
        aria-label={label}
        type="number"
        min={min}
        max={max}
        step={step}
        value={+value.toFixed(3)}
        onChange={(e) => {
          if (e.target.value) set(clamp(+e.target.value, min, max));
        }}
      />
    </label>
  );
}
export function Tools({
  s,
  externalTabs,
}: {
  s: Studio;
  externalTabs?: boolean;
}) {
  const { d, layer: l, layers, tab, change, update } = s;
  const { clips, p } = useData(),
    [query, Q] = useState(""),
    [video, V] = useState("");
  const clip = clips.find((c) => c.id === s.part.id);
  function ratio(v: string) {
    s.Ratio(v);
    s.C(true);
    const r = (aspect(v, d) * (clip?.height || 720)) / (clip?.width || 1280);
    if (!r) return;
    const w = Math.min(1, r),
      h = Math.min(1, 1 / r);
    s.setCrop({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
  }
  async function audio(library: boolean) {
    const path = await pick("Audio");
    if (!path) return;
    const sound = await call<Sound>("sound", { path, library });
    if (library) await pref({ sounds: [sound, ...data().p.sounds] }, true);
    else s.add("audio", sound);
  }
  function soundPatch(sound: Sound, patch: Partial<Sound>) {
    pref({
      sounds: p.sounds.map((x) => (x.id === sound.id ? { ...x, ...patch } : x)),
    });
  }
  const applyPart = (patch: Partial<Part>) =>
    change(
      { parts: d.parts.map((x, j) => (j === s.at ? { ...x, ...patch } : x)) },
      s.at,
    );
  const grade = { ...neutral, ...s.part.grade };
  const i = layers.findIndex((x) => x.key === s.key);
  return (
    <>
      {!externalTabs && (
        <div className="row studioTabs">
          {["Sequence", "Crop", "Adjust", "Layers", "SFX"].map((v) => (
            <button
              key={v}
              className={tab === v ? "active" : ""}
              onClick={() => {
                s.Tab(v);
                s.C(v === "Crop");
              }}
            >
              {v}
            </button>
          ))}
        </div>
      )}
      {tab === "Adjust" && (
        <>
          <h2>Segment {s.at + 1} · Color</h2>
          {(Object.keys(neutral) as (keyof typeof neutral)[]).map((key) => {
            const range =
              key === "exposure"
                ? [-2, 2]
                : key === "contrast" || key === "saturation"
                  ? [0, 2]
                  : [-1, 1];
            return (
              <label key={key} className="grade">
                <span>
                  {key} · {grade[key].toFixed(2)}
                </span>
                <input
                  type="range"
                  aria-label={key}
                  min={range[0]}
                  max={range[1]}
                  step=".05"
                  value={grade[key]}
                  onChange={(e) =>
                    applyPart({ grade: { ...grade, [key]: +e.target.value } })
                  }
                />
              </label>
            );
          })}
          <button onClick={() => applyPart({ grade: undefined })}>
            Reset color
          </button>
          <h2>Playback & fades</h2>
          <Select
            value={(s.part.speed || 1) + "×"}
            options={[
              "0.25×",
              "0.5×",
              "0.75×",
              "1×",
              "1.25×",
              "1.5×",
              "2×",
              "4×",
            ]}
            set={(v) => applyPart({ speed: parseFloat(v) })}
          />
          {number(
            "Fade in (s)",
            s.part.fadeIn || 0,
            10,
            (fadeIn) => applyPart({ fadeIn }),
            0,
            0.1,
          )}
          {number(
            "Fade out (s)",
            s.part.fadeOut || 0,
            10,
            (fadeOut) => applyPart({ fadeOut }),
            0,
            0.1,
          )}
          <small>
            Fades affect video and audio in this segment. Layer positions stay
            fixed on the timeline.
          </small>
        </>
      )}
      {tab === "Crop" && (
        <>
          <h2>Crop segment {s.at + 1}</h2>
          <Select
            options={["Free", "16:9", "9:16", "1:1", "4:3", "Custom"]}
            value={s.ratio}
            set={ratio}
          />
          {s.ratio === "Custom" && (
            <>
              {number(
                "Width / height",
                d.ratio || 1,
                4,
                (n) => change({ ratio: n }),
                0.25,
              )}
              <button onClick={() => ratio("Custom")}>Apply ratio</button>
            </>
          )}
          <p>
            Drag the frame to move it. Drag the white corner to resize. Choose
            Sequence to see the result.
          </p>
          <button
            onClick={() => {
              s.Ratio("Free");
              s.setCrop();
            }}
          >
            Reset crop
          </button>
        </>
      )}
      {tab === "SFX" && (
        <>
          <h2>Sound library</h2>
          <small className="path">{p.cache}\SFX</small>
          <button className="soft" onClick={() => audio(true)}>
            Import sound effect
          </button>
          <input
            placeholder="Find sound or category"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          <small>
            Drag a sound onto the timeline or add it at the playhead. Preview
            plays up to 30 seconds.
          </small>
          <button onClick={() => playing?.stop()}>Stop preview</button>
          {p.sounds
            .filter((x) =>
              (x.name + " " + x.category)
                .toLowerCase()
                .includes(query.toLowerCase()),
            )
            .sort((a, b) => Number(b.favorite) - Number(a.favorite))
            .map((x) => (
              <div key={x.id} className="sound">
                <div className="row">
                  <input
                    className="grow"
                    aria-label="Sound name"
                    value={x.name}
                    onChange={(e) => soundPatch(x, { name: e.target.value })}
                  />
                  <button
                    title="Favorite sound"
                    onClick={() => soundPatch(x, { favorite: !x.favorite })}
                  >
                    {x.favorite ? "★" : "☆"}
                  </button>
                </div>
                <input
                  placeholder="Category"
                  value={x.category}
                  onChange={(e) => soundPatch(x, { category: e.target.value })}
                />
                <div className="row">
                  <button
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }}
                    onPointerUp={(e) => {
                      const rail = document
                        .querySelector(".sequenceRail")
                        ?.getBoundingClientRect();
                      if (
                        rail &&
                        e.clientY >= rail.top &&
                        e.clientY <= rail.bottom &&
                        e.clientX >= rail.left &&
                        e.clientX <= rail.right
                      )
                        s.add(
                          "audio",
                          x,
                          ((e.clientX - rail.left) / rail.width) * s.total,
                        );
                    }}
                  >
                    ⠿ Drag
                  </button>
                  <button onClick={() => listen(x.path)}>Listen</button>
                  <button onClick={() => s.add("audio", x)}>＋ Add</button>
                </div>
              </div>
            ))}
        </>
      )}
      {tab === "Layers" && (
        <>
          <div className="row wrap">
            <button onClick={() => s.add("blur")}>＋ Blur</button>
            <button onClick={() => s.add("pixelate")}>＋ Pixelate</button>
            <button onClick={() => s.add("cover")}>＋ Solid box</button>
            <button onClick={() => s.add("text")}>＋ Text</button>
            <button
              onClick={async () => {
                const path = await pick("Image");
                if (path) {
                  await call("image", { path });
                  s.add("image", path);
                }
              }}
            >
              ＋ Image
            </button>
            <button onClick={() => audio(false)}>＋ Audio</button>
          </div>
          <select
            aria-label="Video layer"
            value={video}
            onChange={(e) => {
              const c = clips.find((c) => c.id === e.target.value);
              if (c) s.add("video", c);
              V("");
            }}
          >
            <option value="">＋ Video track…</option>
            {clips
              .filter((c) => c.duration && !c.offline)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
          </select>
          {!layers.length && (
            <p>
              New layers start at the playhead. Audio accepts music and sounds
              from local files.
            </p>
          )}
          {layers.map((x, j) => (
            <button
              key={x.key}
              className={l === x ? "active" : ""}
              onClick={() => s.select(x)}
            >
              <span className="ell">
                {j + 1} · {x.kind} · {x.name}
              </span>
            </button>
          ))}
          {l && (
            <>
              <div className="row">
                <button
                  disabled={!i}
                  onClick={() => change({ layers: move(layers, i, i - 1) })}
                >
                  ↑
                </button>
                <button
                  disabled={i === layers.length - 1}
                  onClick={() => change({ layers: move(layers, i, i + 1) })}
                >
                  ↓
                </button>
                <button onClick={() => update({ enabled: !l.enabled })}>
                  {l.enabled ? "Disable" : "Enable"}
                </button>
                <button
                  onClick={() =>
                    change({ layers: layers.filter((x) => x !== l) })
                  }
                >
                  Remove
                </button>
              </div>
              {number(
                "Start (s)",
                l.start,
                Math.max(0, s.total - 0.04),
                (start) => {
                  update({ start });
                  s.seek(start);
                },
              )}
              {number(
                "Duration (s)",
                l.length,
                l.duration - l.offset,
                (length) => update({ length }),
                0.04,
              )}
              {l.kind === "text" && (
                <>
                  <textarea
                    maxLength={500}
                    aria-label="Overlay text"
                    value={l.name}
                    onChange={(e) => update({ name: e.target.value })}
                  />
                  <Select
                    value={l.font}
                    options={[
                      "Segoe UI",
                      "Arial",
                      "Impact",
                      "Georgia",
                      "Consolas",
                      "Verdana",
                      "Times New Roman",
                    ]}
                    set={(font) => update({ font })}
                  />
                  {number(
                    "Font size",
                    l.size,
                    240,
                    (size) => update({ size }),
                    10,
                    1,
                  )}
                  <Select
                    value={l.align}
                    options={["left", "center", "right"]}
                    set={(align) => update({ align: align as Layer["align"] })}
                  />
                  <div className="row">
                    <label>
                      Text
                      <input
                        type="color"
                        value={l.color}
                        onChange={(e) => update({ color: e.target.value })}
                      />
                    </label>
                    <label>
                      Background
                      <input
                        type="color"
                        value={l.background}
                        onChange={(e) =>
                          update({ background: e.target.value, box: true })
                        }
                      />
                    </label>
                  </div>
                  <div className="row">
                    {(["box", "outline", "shadow"] as const).map((k) => (
                      <label key={k}>
                        {k}
                        <input
                          type="checkbox"
                          checked={l[k]}
                          onChange={() => update({ [k]: !l[k] })}
                        />
                      </label>
                    ))}
                  </div>
                </>
              )}
              {l.kind !== "audio" && (
                <>
                  <small>Drag on the preview to position this layer.</small>
                  {number(
                    "Left (%)",
                    l.x * 100,
                    95,
                    (x) => update({ x: x / 100 }),
                    0,
                    1,
                  )}
                  {number(
                    "Top (%)",
                    l.y * 100,
                    95,
                    (y) => update({ y: y / 100 }),
                    0,
                    1,
                  )}
                  {number(
                    "Width (%)",
                    l.width * 100,
                    100,
                    (n) => update({ width: n / 100 }),
                    5,
                    1,
                  )}
                  {l.kind === "cover" && (
                    <label>
                      Box color
                      <input
                        type="color"
                        value={l.background}
                        onChange={(e) => update({ background: e.target.value })}
                      />
                    </label>
                  )}
                  {mask(l.kind)
                    ? number(
                        "Height (%)",
                        (l.height ?? 0.22) * 100,
                        100,
                        (n) => update({ height: n / 100 }),
                        5,
                        1,
                      )
                    : number(
                        "Opacity (%)",
                        l.opacity * 100,
                        100,
                        (n) => update({ opacity: n / 100 }),
                        0,
                        1,
                      )}
                </>
              )}
              {(l.kind === "video" || l.kind === "audio") && (
                <>
                  {number(
                    "Trim from (s)",
                    l.offset,
                    Math.max(0, l.duration - 0.04),
                    (offset) =>
                      update({
                        offset,
                        length: Math.min(l.length, l.duration - offset),
                      }),
                  )}
                  {number(
                    "Volume (%)",
                    l.gain * 100,
                    400,
                    (n) => update({ gain: n / 100 }),
                    0,
                    1,
                  )}
                  <div className="row">
                    <button
                      className={l.mute ? "active" : ""}
                      onClick={() => update({ mute: !l.mute })}
                    >
                      Mute
                    </button>
                    <button
                      className={l.solo ? "active" : ""}
                      onClick={() => update({ solo: !l.solo })}
                    >
                      Solo
                    </button>
                    {l.kind === "audio" && (
                      <button
                        onClick={() =>
                          listen(l.path, l.offset, l.length, l.gain)
                        }
                      >
                        Listen
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
export function Lanes({ s }: { s: Studio }) {
  return (
    <div className="lanes">
      {s.layers.map((l, i) => (
        <div
          key={l.key}
          className="lane"
          data-kind={l.kind}
          onClick={() => s.select(l)}
        >
          <button
            className={s.key === l.key ? "active" : ""}
            style={{
              marginLeft: 100 * clamp(l.start / s.total) + "%",
              width:
                100 *
                  clamp(
                    l.length / s.total,
                    0,
                    Math.max(0, 1 - l.start / s.total),
                  ) +
                "%",
              opacity: l.enabled ? 1 : 0.45,
            }}
            title={l.name}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              e.currentTarget.dataset.origin = String(e.clientX);
            }}
            onPointerUp={(e) => {
              const dx = e.clientX - Number(e.currentTarget.dataset.origin);
              if (Math.abs(dx) < 3) return;
              const start = clamp(
                l.start +
                  (dx / e.currentTarget.parentElement!.clientWidth) * s.total,
                0,
                Math.max(0, s.total - 0.04),
              );
              s.change({
                layers: s.layers.map((x, j) => (i === j ? { ...l, start } : x)),
              });
              s.seek(start);
            }}
          >
            <span className="ell">
              {l.kind} · {l.name} · {clock(l.start, true)}
            </span>
          </button>
        </div>
      ))}
    </div>
  );
}
