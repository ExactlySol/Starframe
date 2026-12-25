export const standard = {
  format: "mp4",
  resolution: "Original",
  quality: "Original",
  fps: "Original",
  encoder: "libx264",
  video: "",
  audio: "192",
  limit: "",
  portrait: "",
  streams: "mix",
};
export const examples = [
  { title: "Original Quality" },
  { title: "YouTube 1080p", resolution: "1080", video: "12000" },
  { title: "YouTube 1440p", resolution: "1440", video: "24000" },
  {
    title: "YouTube Shorts",
    resolution: "1080",
    portrait: "yes",
    video: "12000",
  },
  ...["10", "25", "50", "100", "500"].map((limit) => ({
    title: "Discord · " + limit + " MB",
    limit,
    resolution: "720",
    fps: "30",
    audio: "96",
  })),
  {
    title: "Small File Size",
    video: "1200",
    resolution: "720",
    fps: "30",
    audio: "96",
  },
  { title: "GIF", format: "gif" },
  { title: "Audio Only", format: "m4a" },
].map((x) => ({ ...standard, ...x }));
export function plan(o: typeof standard, seconds: number, tracks: number) {
  const limitBytes = Number(o.limit) * 1e6,
    audioRate = Number(o.audio) || 192;
  const audio =
    audioRate * (o.streams === "mix" ? Math.min(1, tracks) : tracks);
  const rate = limitBytes
    ? Math.min(
        200000,
        Math.floor((limitBytes * 0.9 * 8) / 1000 / seconds - audio),
      )
    : Number(o.video);
  const videoRate = o.format === "m4a" ? 0 : rate;
  const invalid =
    o.format !== "gif" &&
    ((o.format !== "m4a" &&
      (o.video || limitBytes) &&
      (videoRate < 64 || videoRate > 200000)) ||
      audioRate < 32 ||
      audioRate > 320);
  return {
    videoRate,
    audioRate,
    limitBytes,
    invalid: !!invalid,
    size: seconds * (videoRate + audio) * 125 * 1.02,
  };
}
