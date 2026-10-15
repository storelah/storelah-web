/**
 * The only WAV that POST /api/capture takes (src/lib/ingest/upload.ts `checkAudio`): RIFF/WAVE, PCM (format 1),
 * 16 kHz, mono, 16-bit little-endian integers. The server's check and the phone's recorder options
 * (apps/mobile/src/features/capture/recorder-config.ts) both read it from here, so they cannot drift apart.
 */
export const WAV_FORMAT = { audioFormat: 1, channels: 1, sampleRate: 16000, bitsPerSample: 16 } as const;
