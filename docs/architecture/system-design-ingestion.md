# Ingestion: how a spoken entry becomes a record

A short overview of the two ways data comes in. For the details, see [capture-pipeline.md](capture-pipeline.md) (the record
button) and [voice-agent.md](voice-agent.md) (the live voice session).

| | Record button (tap to talk) | Live voice session (drawer, `/voice`) |
| --- | --- | --- |
| Voice detection (VAD) | None: holding the button is the recording | Silero VAD on the **agent worker** (server), not the phone |
| Audio stored in the bucket | Yes, **before** the server replies | No |
| Speech-to-text | After upload, in a background job (`x-ai/grok-stt-2.0` on OpenRouter, hedged, no other vendor) | Live, Qwen realtime ASR, only while someone speaks |
| Where the decision is made | Next.js background job | Agent worker |

Both paths use the same decision model (Jev) and write the same two tables in Postgres:

- `records`: the entry itself, its values as JSON, in the table it was filed to.
- `captures`: one row per thing said or typed: the transcript, the decision with its probabilities, the status
  (`processing`, `saved`, `needs_confirmation`, `confirmed`, `failed`, `discarded`) and, for the record button, the
  key of its audio in the bucket.

## 1. Record button

No VAD: the person holds the button to record and lets go to send. The audio is made durable before anything slow
happens, so a closed tab or a server restart never loses an entry.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant O as Outbox (IndexedDB)
    participant API as Next.js /api/capture
    participant S3 as Bucket (MinIO / S3)
    participant DB as Postgres
    participant J as Background job

    B->>B: Hold button → record mic<br/>Let go → WAV, 16 kHz mono
    B->>O: Save the WAV (safe if the tab closes)
    B->>API: POST the WAV
    API->>S3: Put the audio
    API->>DB: Insert captures row (status "processing")
    API-->>B: 202 "got it"
    B->>O: Delete its copy
    API->>J: Queue the capture
    J->>J: Speech-to-text
    J->>J: Parse amounts and dates (rules)
    J->>J: Jev: which table? (one question over every app's tables, with table cards and past entries) + fill-ability + memory
    J->>J: Fill the fields (rules; Qwen LLM only when needed)
    B->>API: GET /api/captures/:id/events (each step pushed; polling GET /api/captures/:id as the fallback)
    alt Confident
        J-->>B: Routed: the card says "Saving to Money"; it says saved and flies into the app once the save lands
        J->>DB: Insert record, capture "saved" (values not fillable: "needs_confirmation", Add details)
    else Unsure (calibrated confidence under CAPTURE_AUTOSAVE_THRESHOLD, or "none of these" but it looks like an entry)
        J->>DB: Capture "needs_confirmation" with the top two tables
    end
    Note over B: Saved → the card flies into its app<br/>Held → the drawer opens (section 2)
```

- **Typed entries** take the same path with no audio: nothing goes to the bucket.
- **Restarts:** a capture still `processing` after `CAPTURE_JOB_STALE_MS` is run again; the job reads the audio back
  from the bucket.
- **Offline:** the entry waits in the outbox and is sent on the next open, or by the service worker's Background Sync.

## 2. Live voice session

Used by the drawer that settles a held entry, and by the `/voice` page. The phone only streams its microphone; voice
detection, speech-to-text and decisions all happen on the agent worker. No audio is stored.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant LK as LiveKit server
    participant A as Agent worker
    participant DB as Postgres

    B->>B: POST /api/livekit/token (the drawer passes the held captureId)
    B->>LK: Join the room, stream the mic (WebRTC)
    LK->>A: Dispatch the agent with {tenantId, userId, captureId?}
    A->>DB: Load the held capture (drawer only)
    A-->>B: Speak the question ("Spending or Daily Spending?")
    loop Each turn
        LK->>A: Mic audio
        A->>A: Silero VAD: speech? Only speech goes on
        A->>A: Qwen realtime ASR + turn detector
        A->>A: Jev decides
        alt Clear
            A->>DB: Save the record (confirms the held capture)
            A-->>B: Event "saved" → drawer closes, card flies to its app
        else Still unsure
            A-->>B: Ask again; event updates the "Which app" bar and the row
        end
    end
```

- **Why VAD on the server:** Qwen's realtime ASR bills every second sent, silence included. The agent's Silero VAD
  sends only speech, plus a little audio before and after it (`AGENT_STT_PREROLL_MS`, `AGENT_STT_HANGOVER_MS`).
- **Drawer sessions stay on their entry:** questions and chat get the question again, and every other reply is about
  the held entry, never a new one.
- **Edits from the drawer** (tapping an app, editing a value) are sent to the agent as RPCs (`ingest.revise`, then
  `ingest.confirm` on Save).
