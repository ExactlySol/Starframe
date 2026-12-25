export type Track = {
  index: number;
  name: string;
  codec: string;
  channels: number;
};
export type Channel = Track & {
  offsetMs?: number;
  gain: number;
  mute: boolean;
  solo: boolean;
  enabled: boolean;
};
export type Clip = {
  tracks?: Track[];
  mix?: Channel[];
  id: string;
  path: string;
  title: string;
  game: string;
  tags: string[];
  collections: string[];
  size: number;
  stamp: number;
  date?: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  codec: string;
  thumb: string;
  rev: string;
  offline: boolean;
  error: string;
  favorite?: boolean;
  link?: string;
  edited?: boolean;
  parentId?: string;
  parentIds?: string[];
  last?: number;
};
export const sorts = [
  "Newest first",
  "Oldest first",
  "Alphabetical",
  "Longest first",
  "Shortest first",
  "Largest first",
  "Smallest first",
];
export type Rect = { x: number; y: number; w: number; h: number };
export type Sound = {
  id: string;
  name: string;
  path: string;
  duration: number;
  category: string;
  favorite: boolean;
};
export type Layer = {
  key: string;
  kind: "audio" | "image" | "video" | "text" | "blur" | "pixelate" | "cover";
  height?: number;
  name: string;
  source: string;
  path: string;
  duration: number;
  start: number;
  offset: number;
  length: number;
  gain: number;
  mute: boolean;
  solo: boolean;
  enabled: boolean;
  x: number;
  y: number;
  opacity: number;
  width: number;
  font: string;
  size: number;
  color: string;
  background: string;
  box: boolean;
  outline: boolean;
  shadow: boolean;
  align: "left" | "center" | "right";
};
export const neutral = {
  brightness: 0,
  contrast: 1,
  saturation: 1,
  exposure: 0,
  temperature: 0,
};
export type Part = {
  grade?: typeof neutral;
  speed?: number;
  fadeIn?: number;
  fadeOut?: number;
  crop?: Rect;
  id: string;
  start: number;
  end: number;
};
export type Draft = {
  layers?: Layer[];
  ratio?: number;
  id: string;
  name: string;
  parts: Part[];
  shape: string;
  fill: boolean;
  modified: number;
};
export const defaults = {
  sounds: [] as Sound[],
  sequences: [] as Draft[],
  folders: [] as string[],
  games: [] as string[],
  collections: [] as string[],
  gameRules: [] as { pattern: string; target: string; folder: boolean }[],
  editorKeys: {
    play: " ",
    back: "arrowleft",
    forward: "arrowright",
    start: "i",
    end: "o",
    undo: "ctrl+z",
    redo: "ctrl+y",
  },
  mixerDefaults: [] as Pick<
    Channel,
    "gain" | "enabled" | "mute" | "solo" | "offsetMs"
  >[],
  aliases: {} as Record<string, string>,
  icons: {} as Record<string, string>,
  art: {} as Record<string, string>,
  checkUpdates: true,
  autoInstall: true,
  offlineMode: false,
  provider: "Ask every time",
  nativeYoutube: true,
  uploadPrivacy: "private",
  descriptionTemplate: "",
  remember: true,
  width: 0,
  height: 0,
  recursive: true,
  auto: true,
  cache: "",
  folder: "",
  storageAuto: true,
  view: "Grid",
  sort: sorts[0],
  size: 320,
  compact: false,
  collapsed: false,
  accent: "#8B5CF6",
  theme: "Cosmic Midnight",
  palette: {} as Record<string, string>,
  themes: [] as { name: string; colors: Record<string, string> }[],
  layout: [] as string[],
  hidden: [] as string[],
  folded: [] as string[],
  pins: [] as string[],
  symbols: {} as Record<string, string>,
  checks: false,
  steam: true,
  hideOriginals: true,
  gameTitles: {} as Record<string, string>,
  animations: true,
  hardware: true,
  speed: 1,
  volume: 0.75,
  autoplay: true,
  cacheMB: 512,
  hoverPreview: true,
  rememberPosition: true,
  rules: [] as {
    name: string;
    smart: boolean;
    filters: typeof empty;
    sort: string;
  }[],
  exportPresets: [] as (Record<string, string> & { title: string })[],
  format: "mp4",
  resolution: "Original",
  quality: "Original",
  encoder: "libx264",
  threads: 2,
  parallel: 1,
  low: false,
  pause: true,
  sharex: "",
  started: false,
};
export type Pref = typeof defaults;
export const empty = {
  game: "",
  collection: "",
  search: "",
  tag: "",
  favorite: false,
  edited: false,
  date: "",
  until: "",
  duration: "",
  status: "",
  size: "",
};
export const date = (c: Clip) => Date.parse(c.date || "") || c.stamp;
export const bytes = (n: number) =>
  n >= 1073741824
    ? (n / 1073741824).toFixed(2) + " GB"
    : (n / 1048576).toFixed(1) + " MB";
export const clock = (n: number, exact = false) => {
  const t = Math.round((n || 0) * 1000),
    pad = (x: number) => String(Math.floor(x)).padStart(2, "0");
  return (
    (t >= 3600000 ? pad(t / 3600000) + ":" : "") +
    pad((t / 60000) % 60) +
    ":" +
    pad((t / 1000) % 60) +
    (exact ? "." + String(t % 1000).padStart(3, "0") : "")
  );
};
export const split = (v: string) =>
  Array.from(
    new Set(
      v
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  );
export function uploadedTitle(title: string) {
  return title.trim().replace(/( \[Uploaded\])+$/, "") + " [Uploaded]";
}
export function originalIds(c: Clip) {
  return [
    ...new Set([...(c.parentId ? [c.parentId] : []), ...(c.parentIds || [])]),
  ].filter((id) => id !== c.id);
}
export function visibleClips(clips: Clip[], hide: boolean) {
  if (!hide) return clips;
  const hidden = new Set(
    clips.filter((c) => c.edited && !c.offline).flatMap(originalIds),
  );
  return clips.filter((c) => c.edited || !hidden.has(c.id));
}
export function validTrim(c: Clip, range: unknown) {
  return (
    Array.isArray(range) &&
    range.length === 2 &&
    range.every(Number.isFinite) &&
    range[0] >= 0 &&
    range[0] < range[1] &&
    range[1] <= c.duration
  );
}
export function filter(
  clips: Clip[],
  page: string,
  f: typeof empty,
  sort: string,
  titles: Record<string, string> = {},
) {
  const q = f.search.trim().toLowerCase(),
    from = Date.parse(f.date + "T00:00:00"),
    to = Date.parse(f.until + "T23:59:59.999");
  return clips
    .filter((c) => {
      if (
        (page === "Favorites" && !c.favorite) ||
        (page === "Recent" && !c.last) ||
        (page === "Edited Clips" && !c.edited) ||
        (page === "Uploaded Clips" && !c.link)
      )
        return false;
      if (
        (f.game && f.game !== c.game) ||
        (f.collection && !c.collections.includes(f.collection))
      )
        return false;
      if (
        q &&
        ![
          c.title,
          c.game,
          titles[c.game] || "",
          c.path,
          ...c.tags,
          ...c.collections,
        ].some((x) => x.toLowerCase().includes(q))
      )
        return false;
      if (
        (f.favorite && !c.favorite) ||
        (f.edited && !c.edited) ||
        (f.tag &&
          !c.tags.some((t) => t.toLowerCase() === f.tag.trim().toLowerCase()))
      )
        return false;
      if (date(c) < from || date(c) > to) return false;
      if (
        (f.status === "Favorites" && !c.favorite) ||
        (f.status === "Edited" && !c.edited) ||
        (f.status === "Uploaded" && !c.link) ||
        (f.status === "Unuploaded" && c.link)
      )
        return false;
      if (
        (f.duration === "Short clips" && c.duration > 60) ||
        (f.duration === "1–10 min" &&
          (c.duration <= 60 || c.duration >= 600)) ||
        (f.duration === "Full recordings" && c.duration < 600)
      )
        return false;
      const mb = c.size / 1048576;
      return !(
        (f.size === "< 100 MB" && mb >= 100) ||
        (f.size === "100 MB – 1 GB" && (mb < 100 || mb >= 1024)) ||
        (f.size === "≥ 1 GB" && mb < 1024) ||
        (f.size === "≥ 5 GB" && mb < 5120)
      );
    })
    .sort((a, b) =>
      page === "Recent"
        ? (b.last || 0) - (a.last || 0)
        : [
            () => date(b) - date(a),
            () => date(a) - date(b),
            () => a.title.localeCompare(b.title),
            () => b.duration - a.duration,
            () => a.duration - b.duration,
            () => b.size - a.size,
            () => a.size - b.size,
          ][Math.max(0, sorts.indexOf(sort))](),
    );
}

export function selectIds(
  items: Clip[],
  ids: string[],
  anchor: string,
  id: string,
  range: boolean,
  add: boolean,
) {
  const a = items.findIndex((c) => c.id === anchor),
    b = items.findIndex((c) => c.id === id);
  if (range && a >= 0 && b >= 0)
    return [
      ...new Set([
        ...(add ? ids : []),
        ...items.slice(Math.min(a, b), Math.max(a, b) + 1).map((c) => c.id),
      ]),
    ];
  return ids.includes(id) ? ids.filter((k) => k !== id) : [...ids, id];
}
