"use client";

/**
 * A minimal player for an entry's recording: one soft grey play/pause button (not black, so it does not read as the page's action), a thin track that fills as it plays (tap
 * or drag it to seek), and the time. Replaces the browser's own audio controls, which look different on every
 * platform. The file is fetched only on the first press (preload="none").
 */
import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PauseIcon, PlayIcon } from "@hugeicons/core-free-icons";

const clock = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");

export function MiniPlayer({ src }: { src: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    const onTime = () => setTime(a.currentTime);
    const onMeta = () => setDuration(Number.isFinite(a.duration) ? a.duration : 0);
    const onEnd = () => setPlaying(false);
    const onError = () => (setFailed(true), setPlaying(false));
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("durationchange", onMeta);
    a.addEventListener("ended", onEnd);
    a.addEventListener("error", onError);
    return () => {
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("loadedmetadata", onMeta);
      a.removeEventListener("durationchange", onMeta);
      a.removeEventListener("ended", onEnd);
      a.removeEventListener("error", onError);
    };
  }, []);

  function toggle() {
    const a = audio.current;
    if (!a) return;
    if (a.paused) {
      void a.play().then(() => setPlaying(true), () => setFailed(true));
    } else {
      a.pause();
      setPlaying(false);
    }
  }

  /** Seeks to where the pointer is on the track. */
  function seek(clientX: number) {
    const a = audio.current;
    const el = track.current;
    if (!a || !el || !duration) return;
    const r = el.getBoundingClientRect();
    a.currentTime = Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * duration;
    setTime(a.currentTime);
  }

  if (failed) return <p className="text-xs text-ink-3">The recording could not be played.</p>;

  const share = duration ? Math.min(1, time / duration) : 0;
  return (
    <div className="flex items-center gap-3">
      <audio ref={audio} src={src} preload="none" />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause recording" : "Play recording"}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink outline-none transition hover:bg-line active:scale-95 focus-visible:ring-4 focus-visible:ring-surface-2"
      >
        <HugeiconsIcon icon={playing ? PauseIcon : PlayIcon} size={16} strokeWidth={2} />
      </button>
      <div
        ref={track}
        role="slider"
        aria-label="Position"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(time)}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          seek(e.clientX);
        }}
        onPointerMove={(e) => e.buttons === 1 && seek(e.clientX)}
        onKeyDown={(e) => {
          const a = audio.current;
          if (!a || !duration) return;
          if (e.key === "ArrowRight") a.currentTime = Math.min(duration, a.currentTime + 2);
          if (e.key === "ArrowLeft") a.currentTime = Math.max(0, a.currentTime - 2);
        }}
        className="group relative h-6 flex-1 cursor-pointer touch-none outline-none"
      >
        <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-surface-2" />
        <span className="absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-ink-2" style={{ width: `${share * 100}%` }} />
        <span
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink-2 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          style={{ left: `${share * 100}%` }}
        />
      </div>
      <span className="w-20 shrink-0 text-right text-xs tabular-nums text-ink-3">
        {clock(time)} / {clock(duration)}
      </span>
    </div>
  );
}
