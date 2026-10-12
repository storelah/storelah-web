"use client";

/**
 * A minimal player for an entry's recording: one soft grey play/pause button (not black, so it does not read as the
 * page's action) and the time beside it. No seek track: these recordings are a few seconds long. Replaces the browser's own audio controls, which look different on every
 * platform. The file is fetched only on the first press (preload="none").
 */
import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PauseIcon, PlayIcon } from "@hugeicons/core-free-icons";

const clock = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");

export function MiniPlayer({ src }: { src: string }) {
  const audio = useRef<HTMLAudioElement>(null);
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

  if (failed) return <p className="text-xs text-ink-3">The recording could not be played.</p>;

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
      <span className="text-xs tabular-nums text-ink-3">
        {clock(time)} / {clock(duration)}
      </span>
    </div>
  );
}
