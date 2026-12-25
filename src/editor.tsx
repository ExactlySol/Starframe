import { useEffect, useState, useRef } from "react";
import { asset } from "./store";
import { Clip, clock } from "./model";
import "./editor.css";
export function Poster({ clip }: { clip?: Clip }) {
  const [url, set] = useState(""),
    ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let alive = true;
    set("");
    if (!clip?.thumb || !ref.current) return;
    const observer = new IntersectionObserver(([item]) => {
      if (!item.isIntersecting) return;
      observer.disconnect();
      asset(clip, true)
        .then((x) => {
          if (alive) set(x);
        })
        .catch(() => {});
    });
    observer.observe(ref.current);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [clip?.id, clip?.thumb, clip?.rev]);
  return (
    <span
      ref={ref}
      className="film"
      style={
        url
          ? { backgroundImage: "url(" + JSON.stringify(url) + ")" }
          : undefined
      }
    />
  );
}
export function Ruler({
  duration,
  seek,
  zoom,
}: {
  duration: number;
  seek: (n: number) => void;
  zoom: number;
}) {
  const raw = duration / (10 * zoom),
    unit = 10 ** Math.floor(Math.log10(raw || 1));
  const step = ([1, 2, 5, 10].find((n) => n * unit >= raw) || 10) * unit;
  return (
    <div
      className="timeScale"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const r = e.currentTarget.getBoundingClientRect();
        seek((duration * (e.clientX - r.left)) / r.width);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          const r = e.currentTarget.getBoundingClientRect();
          seek(
            duration * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
          );
        }
      }}
    >
      {Array.from({ length: Math.ceil(duration / step) }, (_, i) => (
        <span
          key={i}
          style={{
            left: ((i * step) / duration) * 100 + "%",
            width: (step / duration) * 100 + "%",
          }}
        >
          {clock(i * step, step < 1)}
        </span>
      ))}
    </div>
  );
}
