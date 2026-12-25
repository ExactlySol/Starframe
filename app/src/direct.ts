import type { Clip } from "./model";
type Transport = (
  op: string,
  request: Record<string, unknown>,
) => Promise<{ clip: Clip; warning: string }>;
export function describe(clip: Clip, template = "") {
  const fields: Record<string, string> = {
    title: clip.title,
    game: clip.game || "",
    tags: clip.tags.join(", "),
  };
  return template.replace(/\{(title|game|tags)\}/g, (_, name) =>
    fields[name].replace(/[<>]/g, ""),
  );
}
export function initialPrivacy(value: string) {
  return value === "unlisted" || value === "public" ? value : "private";
}
export async function quickUpload(
  clip: Clip,
  transport: Transport,
  privacy: "private" | "unlisted",
  description = "",
) {
  if (privacy !== "private" && privacy !== "unlisted")
    throw Error("Choose private or unlisted.");
  if (
    new TextEncoder().encode(description).length > 5000 ||
    /[<>]/.test(description)
  )
    throw Error(
      "Edit the description before uploading. Use up to 5,000 bytes without angle brackets.",
    );
  if (clip.offline) throw Error("Reconnect the drive first.");
  const title = Array.from(
    clip.title
      .replace(/ \[Uploaded\]$/, "")
      .replace(/[<>]/g, "")
      .trim() || "Starframe clip",
  )
    .slice(0, 100)
    .join("");
  const tags: string[] = [];
  let remaining = 480;
  for (const label of clip.tags) {
    const tag = label.replace(/[<>]/g, "").trim();
    const cost = tag.length + 3;
    if (tag && cost <= remaining) {
      tags.push(tag);
      remaining -= cost;
    }
  }
  return transport("upload", {
    id: clip.id,
    title,
    description,
    tags,
    thumbnail: "",
    privacy,
    confirmed: true,
  });
}
