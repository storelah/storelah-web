/**
 * LiveKit settings for the token route, read from the environment at request time (src/lib/env.ts covers the app;
 * the voice agent reads the same variables in agent/config.ts). A missing key fails the request with a message
 * naming the variable.
 */
/** True when the three LiveKit variables are set. Production runs without a LiveKit server until one is deployed. */
export function livekitConfigured(): boolean {
  return !!(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);
}

export function livekitEnv() {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const serverUrl = process.env.LIVEKIT_URL;
  const missing = [!serverUrl && "LIVEKIT_URL", !apiKey && "LIVEKIT_API_KEY", !apiSecret && "LIVEKIT_API_SECRET"].filter(Boolean);
  if (!serverUrl || !apiKey || !apiSecret) throw new Error(`Missing environment variable ${missing.join(", ")}. See the LiveKit section of .env.example.`);
  return {
    apiKey,
    apiSecret,
    /** The server's own address, for its API (RoomServiceClient). */
    serverUrl,
    /** What the browser connects to: LIVEKIT_PUBLIC_URL when the agent reaches the server by another address. */
    publicUrl: process.env.LIVEKIT_PUBLIC_URL || serverUrl,
    /** Must match the agent worker's AGENT_NAME (agent/config.ts), or the dispatch finds no worker. */
    agentName: process.env.AGENT_NAME || "ingest-agent",
  };
}
