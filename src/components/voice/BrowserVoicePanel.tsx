"use client";

/**
 * Settings and a dev readout for the browser voice (AGENT_TTS=browser): one voice per language, the echo guard, and
 * the measured latency of the last utterances (text ready → speech started).
 */
import { cx } from "@/components/ui";
import { pickVoice, voicesFor, type BrowserSpeechSettings, type SpeechLang, type SpeechSample, type VoiceOption } from "./browser-speech";

const LANGS: { lang: SpeechLang; label: string }[] = [
  { lang: "en", label: "English voice" },
  { lang: "ms", label: "Malay voice" },
];

export function BrowserVoicePanel({
  voices,
  settings,
  samples,
  speaking,
  onVoice,
  onEchoGuard,
  onStop,
}: {
  voices: VoiceOption[];
  settings: BrowserSpeechSettings | null;
  samples: SpeechSample[];
  speaking: boolean;
  onVoice: (lang: SpeechLang, uri: string | null) => void;
  onEchoGuard: (on: boolean) => void;
  onStop: () => void;
}) {
  const latencies = samples.map((s) => s.latencyMs).filter((n): n is number => n != null);
  const median = latencies.length ? latencies.slice().sort((a, b) => a - b)[Math.floor(latencies.length / 2)] : null;

  return (
    <details className="rounded-[var(--radius-md)] bg-surface px-4 py-3 text-sm">
      <summary className="cursor-pointer text-ink-2">
        Browser voice{median != null && <span className="ml-2 text-ink-3">· start {median} ms</span>}
      </summary>
      <div className="mt-3 space-y-3">
        {LANGS.map(({ lang, label }) => {
          const options = voicesFor(voices, lang);
          const auto = pickVoice(voices, lang, null);
          return (
            <label key={lang} className="block space-y-1">
              <span className="text-xs text-ink-3">{label}</span>
              {options.length === 0 ? (
                <p className="text-ink-3">{lang === "ms" ? "No Malay voice on this device; Malay lines use the English voice." : "No English voice on this device."}</p>
              ) : (
                <select className="input" value={settings?.voices[lang] ?? ""} onChange={(e) => onVoice(lang, e.target.value || null)}>
                  <option value="">Automatic{auto ? ` (${auto.name})` : ""}</option>
                  {options.map((v) => (
                    <option key={v.uri} value={v.uri}>
                      {v.name} · {v.lang}
                      {v.local ? "" : " · online"}
                    </option>
                  ))}
                </select>
              )}
            </label>
          );
        })}
        <label className="flex items-center gap-2 text-ink-2">
          <input type="checkbox" checked={settings?.echoGuard ?? true} onChange={(e) => onEchoGuard(e.target.checked)} />
          Mute the mic while the agent speaks (turn off with headphones)
        </label>
        <div className="flex items-center gap-3">
          <span className="text-xs text-ink-3">Last utterances, text ready → speech start</span>
          {speaking && (
            <button type="button" onClick={onStop} className="ml-auto rounded-full px-2 py-0.5 text-xs text-ink-2 hover:bg-surface-2">
              Stop speaking
            </button>
          )}
        </div>
        {samples.length === 0 ? (
          <p className="text-ink-3">Nothing spoken yet.</p>
        ) : (
          <ol className="space-y-1 font-mono text-xs">
            {samples.map((s) => (
              <li key={s.id} className={cx("truncate", s.error ? "text-bad" : "text-ink-2")}>
                {s.error ? s.error : s.latencyMs != null ? `${s.latencyMs} ms` : "…"} · {s.lang} · {s.voice} · {s.text}
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  );
}
