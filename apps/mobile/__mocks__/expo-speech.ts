// Jest mock for expo-speech: nothing is spoken. Each speak() is recorded with its options, so a test can play the
// utterance's start and end (`__start(i)`, `__done(i)`); stop() ends every pending one as stopped.
type Options = { language?: string; voice?: string; onStart?: () => void; onDone?: () => void; onStopped?: () => void };

export enum VoiceQuality {
  Default = "Default",
  Enhanced = "Enhanced",
}
export type Voice = { identifier: string; name: string; quality: VoiceQuality; language: string };

export const utterances: { text: string; options: Options; ended: boolean }[] = [];
let voices: Voice[] = [];

export const speak = jest.fn((text: string, options: Options = {}) => {
  utterances.push({ text, options, ended: false });
});
export const stop = jest.fn(async () => {
  for (const u of utterances)
    if (!u.ended) {
      u.ended = true;
      u.options.onStopped?.();
    }
});
export const getAvailableVoicesAsync = jest.fn(async () => voices);
export const isSpeakingAsync = jest.fn(async () => utterances.some((u) => !u.ended));

export function __start(i: number) {
  utterances[i].options.onStart?.();
}
export function __done(i: number) {
  utterances[i].ended = true;
  utterances[i].options.onDone?.();
}
export function __setVoices(list: Voice[]) {
  voices = list;
}
export function __reset() {
  utterances.length = 0;
  voices = [];
  speak.mockClear();
  stop.mockClear();
}
