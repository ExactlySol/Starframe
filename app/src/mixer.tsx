import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Channel, Clip } from "./model";
import { call, put, toast, data, pref } from "./store";
import { Range } from "./ui";

export function audible(t: Channel, mix: Channel[]) {
  return (
    t.enabled &&
    !t.mute &&
    (!mix.some((x) => x.enabled && !x.mute && x.solo) || t.solo)
  );
}
function channels(c: Clip): Channel[] {
  return (c.tracks || []).map((track, i) => ({
    ...track,
    gain: 1,
    mute: false,
    solo: false,
    enabled: true,
    ...(c.mix?.[i] ?? data().p.mixerDefaults.at(i) ?? {}),
    index: i,
  }));
}

// Keep one scheduled block ahead. Every source uses the same AudioContext
// clock, so touching a fader never restarts the other tracks.
class Monitor {
  ctx = new AudioContext({ sampleRate: 48000 });
  master = this.ctx.createGain();
  nodes: { gain: GainNode; meter: AnalyserNode }[] = [];
  sources = new Set<AudioBufferSourceNode>();
  epoch = 0;
  anchor = 0;
  origin = 0;
  rate = 1;
  pending?: Promise<void>;
  timer = 0;
  constructor(
    public id: string,
    public count: number,
    public offsets: number[],
    public video: HTMLVideoElement,
  ) {
    this.master.connect(this.ctx.destination);
    for (let i = 0; i < count; i++) {
      const gain = this.ctx.createGain(),
        meter = this.ctx.createAnalyser();
      meter.fftSize = 1024;
      gain.connect(meter);
      meter.connect(this.master);
      this.nodes.push({ gain, meter });
    }
  }
  apply(mix: Channel[], level: number) {
    this.master.gain.value = level;
    mix.forEach((t, i) => {
      this.nodes[i].gain.gain.value = audible(t, mix) ? t.gain : 0;
    });
  }
  stop() {
    this.epoch++;
    clearInterval(this.timer);
    for (const s of this.sources) {
      s.stop();
      s.disconnect();
    }
    this.sources.clear();
    for (const bar of document.querySelectorAll<HTMLMeterElement>(
      ".track meter",
    ))
      bar.value = 0;
  }
  close() {
    this.stop();
    this.ctx.close();
  }
  async decode(start: number, epoch: number) {
    const buffers: AudioBuffer[] = [];
    for (let first = 0; first < this.count; first += 8) {
      if (epoch !== this.epoch) return [];
      const raw = new Int16Array(
        await invoke<ArrayBuffer>("pcm", {
          id: this.id,
          start,
          first,
          offsets: this.offsets,
        }),
      );
      const n = Math.min(this.count - first, 8);
      for (let i = 0; i < n; i++) {
        const buffer = this.ctx.createBuffer(2, raw.length / (2 * n), 48000);
        for (let side = 0; side < 2; side++) {
          const samples = buffer.getChannelData(side);
          for (let j = 0, k = 2 * i + side; j < samples.length; j++, k += 2 * n)
            samples[j] = raw[k] / 32768;
        }
        buffers.push(buffer);
      }
    }
    return buffers;
  }
  async start(resume = false) {
    this.stop();
    const v = this.video,
      epoch = this.epoch,
      start = v.currentTime;
    this.rate = v.playbackRate;
    try {
      await this.ctx.resume();
      if (this.pending) await this.pending;
      if (epoch !== this.epoch) return;
      const schedule = async (pos: number) => {
        const buffers = await this.decode(pos, epoch);
        if (epoch !== this.epoch) return;
        if (pos === start) {
          if (resume) await v.play();
          if (epoch !== this.epoch || v.paused) return;
          this.origin = v.currentTime;
          this.anchor = this.ctx.currentTime;
        }
        const when = this.anchor + (pos - this.origin) / this.rate;
        const now = this.ctx.currentTime;
        buffers.forEach((buffer, i) => {
          const src = this.ctx.createBufferSource();
          src.buffer = buffer;
          src.playbackRate.value = this.rate;
          src.connect(this.nodes[i].gain);
          this.sources.add(src);
          src.onended = () => this.sources.delete(src);
          src.start(Math.max(now, when), Math.max(0, (now - when) * this.rate));
        });
      };
      await (this.pending = schedule(start));
      if (epoch !== this.epoch || v.paused) return;
      const samples = new Float32Array(1024);
      const bars = document.querySelectorAll<HTMLMeterElement>(".track meter");
      let next = start + 8,
        loading = false;
      this.timer = window.setInterval(() => {
        if (v.paused || v.seeking) {
          this.stop();
          return;
        }
        if (
          Math.abs(
            this.origin +
              (this.ctx.currentTime - this.anchor) * this.rate -
              v.currentTime,
          ) > 0.16
        ) {
          this.start();
          return;
        }
        if (
          next < v.duration &&
          !loading &&
          v.currentTime + Math.max(3, 2 * this.rate) > next
        ) {
          loading = true;
          this.pending = schedule(next)
            .catch((e) => {
              if (epoch === this.epoch) {
                toast(e);
                v.pause();
              }
            })
            .finally(() => (loading = false));
          next += 8;
        }
        this.nodes.forEach(({ meter }, i) => {
          meter.getFloatTimeDomainData(samples);
          let peak = 0;
          for (const x of samples) peak = Math.max(peak, Math.abs(x));
          if (bars[i])
            bars[i].value = Math.max(
              0,
              1 + (20 * Math.log10(peak || 0.0001)) / 60,
            );
        });
      }, 80);
    } catch (e) {
      if (epoch === this.epoch) {
        v.pause();
        toast("Audio preview failed. " + e);
      }
    } finally {
      if (epoch === this.epoch) this.pending = undefined;
    }
  }
}

export function useMixer(
  c: Clip,
  video: React.RefObject<HTMLVideoElement | null>,
  editing: boolean,
  level: number,
) {
  const [mix, set] = useState(() => channels(c)),
    monitor = useRef<Monitor | null>(null),
    [waiting, wait] = useState(false);
  const preparing = useRef(false);
  useEffect(() => {
    if (!c.tracks) {
      call<Clip>("metadata", { id: c.id }).then((x) => {
        put(x);
        set(channels(x));
      });
    }
  }, [c.id]);
  useEffect(() => {
    const v = video.current!;
    if (!editing || !mix.length) return;
    const m = new Monitor(
      c.id,
      mix.length,
      mix.map((t) => t.offsetMs ?? 0),
      v,
    );
    if (v.paused) m.ctx.suspend();
    monitor.current = m;
    v.muted = true;
    m.apply(mix, level);
    const sync = () => {
      if (!v.paused && !preparing.current && !v.seeking) m.start();
    };
    const stop = () => {
        m.stop();
        if (v.paused && m.ctx.state === "running") m.ctx.suspend();
      },
      stall = () => {
        if (!preparing.current) m.stop();
      };
    v.addEventListener("playing", sync);
    v.addEventListener("pause", stop);
    v.addEventListener("seeking", stop);
    v.addEventListener("seeked", sync);
    v.addEventListener("ratechange", sync);
    v.addEventListener("waiting", stall);
    sync();
    return () => {
      v.removeEventListener("playing", sync);
      v.removeEventListener("pause", stop);
      v.removeEventListener("seeking", stop);
      v.removeEventListener("seeked", sync);
      v.removeEventListener("ratechange", sync);
      v.removeEventListener("waiting", stall);
      m.close();
      monitor.current = null;
      v.muted = false;
    };
  }, [editing, mix.length, c.id, mix.map((t) => t.offsetMs ?? 0).join()]);
  useEffect(() => {
    monitor.current?.apply(mix, level);
  }, [mix, level]);
  const changes = useRef<Promise<unknown>>(Promise.resolve()),
    delayed = useRef<Channel[] | null>(null),
    timer = useRef(0);
  function flush() {
    clearTimeout(timer.current);
    const value = delayed.current;
    delayed.current = null;
    if (value)
      changes.current = changes.current
        .then(() => call<Clip>("patch", { id: c.id, mix: value }))
        .then((x) => put(x))
        .catch(toast);
  }
  useEffect(() => flush, []);
  function change(i: number, patch: Partial<Channel>) {
    const next = mix.map((t, j) => (i === j ? { ...t, ...patch } : t));
    set(next);
    delayed.current = next;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 300);
  }
  async function play() {
    const m = monitor.current,
      v = video.current!;
    if (!m) return v.play();
    if (preparing.current) return;
    preparing.current = true;
    wait(true);
    try {
      if (v.seeking)
        await new Promise<void>((r) =>
          v.addEventListener("seeked", () => r(), { once: true }),
        );
      if (m === monitor.current) await m.start(true);
    } finally {
      preparing.current = false;
      wait(false);
    }
  }
  return {
    mix,
    play,
    waiting,
    view: (
      <div className="mixer">
        <div className="row">
          <h2 className="grow">Audio mixer</h2>
          <button
            disabled={!mix.length}
            onClick={() =>
              pref(
                {
                  mixerDefaults: mix.map(
                    ({ gain, enabled, solo, mute, offsetMs }) => ({
                      gain,
                      enabled,
                      solo,
                      mute,
                      offsetMs,
                    }),
                  ),
                },
                true,
              ).then(() => toast("Mixer defaults saved by track number"))
            }
          >
            Save defaults
          </button>
          <small>{c.tracks ? mix.length + " tracks" : "Reading…"}</small>
        </div>
        {mix.map((t, i) => (
          <div key={i} className={"track " + (audible(t, mix) ? "" : "quiet")}>
            <div className="row">
              <input
                type="checkbox"
                title="Include in preview and export"
                checked={t.enabled}
                onChange={() => change(i, { enabled: !t.enabled })}
              />
              <input
                className="grow"
                aria-label={"Track " + (i + 1) + " name"}
                value={t.name}
                onChange={(e) => change(i, { name: e.target.value })}
                onBlur={() => {
                  if (!t.name.trim()) change(i, { name: "Track " + (i + 1) });
                  flush();
                }}
              />
              <button
                title="Mute track"
                aria-pressed={t.mute}
                onClick={() => change(i, { mute: !t.mute })}
              >
                M
              </button>
              <button
                title="Solo track"
                aria-pressed={t.solo}
                onClick={() => change(i, { solo: !t.solo })}
              >
                S
              </button>
            </div>
            <div className="row">
              <Range
                title={"Track " + (i + 1) + " volume"}
                value={t.gain}
                max={2}
                set={(gain) => change(i, { gain })}
              />
              <small>{Math.round(t.gain * 100)}%</small>
            </div>
            <label className="row">
              Sync (ms)
              <input
                type="number"
                min={-2000}
                max={2000}
                step={1}
                title="Positive delays audio. Negative advances audio."
                value={t.offsetMs ?? 0}
                onChange={(e) =>
                  change(i, {
                    offsetMs: Math.max(
                      -2000,
                      Math.min(2000, Math.round(Number(e.target.value))),
                    ),
                  })
                }
                onBlur={flush}
              />
            </label>
            <meter min="0" max="1" value={0} aria-label={t.name + " level"} />
          </div>
        ))}
      </div>
    ),
  };
}
