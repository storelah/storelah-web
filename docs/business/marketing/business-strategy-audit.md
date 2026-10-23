# Business strategy audit: Storelah as the user-owned data layer for AI

Council run 2026-10-21 on [positioning.md](positioning.md). Storelah is judged as the integration layer between a person and every AI model: a consumer app captures by voice and camera into the person's own database, and any AI connects over MCP. Pricing was not given, so the council assumed freemium with a paid tier.

## Votes

| Persona | Vote | One line |
| --- | --- | --- |
| Venture Capitalist | Concern | The right layer to own if AI wins, but the business only exists once MCP ships and people connect it. |
| Growth Marketer | Approve, with changes | "Tell it once, every AI knows" is a clear hook. It needs a demo, not a definition. |
| Cynical Competitor | Concern | OpenAI, Anthropic and Google want to own your context, not rent it from you. |
| Target Customer | Concern | I'm tired of re-explaining myself to each AI. I don't know what MCP is and shouldn't have to. |

## Is anyone already the consumer's own data layer for AI?

Not for consumers. The nearby players:

- **Model-owned memory** (ChatGPT memory, Claude memory, Gemini personal context, Apple Intelligence): each one is locked to one AI. This is the gap: nobody holds one copy that works across all of them.
- **Memory APIs for developers** (Mem0, Supermemory, Zep): they sell to companies building AI apps, not to people. They prove the layer has value, but none is a consumer brand.
- **Personal AI and life-logging** (Personal.ai, Limitless, now Meta; Bee, now Amazon): they own the data and the AI together, which is the opposite of model-neutral.
- **Data-ownership projects** (Solid/Inrupt, digi.me): right idea, built before AI made the data useful. They stalled because ownership alone gave people nothing to do.

So "the consumer-owned, model-neutral data layer" is open. Storelah can credibly claim to be early. "First" is fine for investors and risky in public.

## Persona findings

### Venture Capitalist (Concern)

- This is a platform bet with the right shape: the more AIs people use, the more a neutral layer is worth. Switching cost grows with every record, and it works across models instead of inside one.
- The app plus the layer answers the cold-start problem that killed the ownership projects: the data gets filled before anyone needs MCP.
- The risk is timing. Consumer MCP is young. Connector directories in Claude and ChatGPT make it one click, but most people have never added one.
- Wants to see: share of active users who connect at least one AI, queries per connected user per week, and retention of connected users against unconnected ones.

### Growth Marketer (Approve, with changes)

- "Tell Storelah once, and every AI you use knows it" explains the value without the word MCP. Use it.
- Show it, don't define it: one video of saying something into Storelah, then asking Claude and ChatGPT about it and both answering from the same data.
- Distribution: being listed in the Claude and ChatGPT connector directories is the acquisition channel nobody else in the consumer space is working. Each connected AI becomes a place people discover Storelah.
- "Data layer" and "integration layer" are investor words. Users hear "your own database every AI can use".

### Cynical Competitor (Concern)

- Model companies want your context inside their app because it locks you in. They will improve their own memory and may make outside connectors less convenient.
- The counter is that people already use several AIs, and none of the big players can be neutral. Storelah wins by being Switzerland, and loses if it looks like one more memory feature.
- Structured data is the real edge. Model memory is loose notes; Storelah stores records with fields that an AI can query and count accurately. Lead with that difference.
- MCP is not shipped. Until it is, the whole position is a promise, and a competitor can say the same words.

### Target Customer (Concern)

- "Yes, I'm tired of telling each AI who I am and what I've done. If one place holds it and they all read it, that's useful."
- "I won't set up a server. If connecting is one tap inside Claude or ChatGPT, fine."
- "Who can read my data, and can I take it away?" is the first question. The answer has to be visible before connecting.
- Would pay once two or more AIs are reading from it. Before that, it's just another notes app.

## The disagreement map

- **Growth vs Cynic on the platforms.** The marketer sees connector directories as free distribution; the Cynic sees platforms that can throttle or copy. Resolution: use the directories now, and make the structured, portable data the thing they can't copy.
- **VC vs Customer on timing.** The VC needs connected-AI numbers; the customer doesn't know what connecting means. Resolution: make connecting one tap and put it in onboarding, so the metric moves.
- **VC vs Cynic on "first".** The VC wants a category claim; the Cynic says memory features already exist. Resolution: claim "first consumer-owned layer that works across AIs" to investors only, and prove it by shipping.

## Positioning refinements

**Company, one sentence (recommended):**

> Storelah is the personal data layer for the AI era: a consumer app that turns what people say and snap into a database they own, which any AI model connects to through MCP.

**Investor:**

> Storelah is the first user-owned integration layer between people and AI models, starting with consumers in Malaysia and Singapore.

**Users:**

> Tell Storelah once, and every AI you use knows it.

## Actionable next steps

1. **Ship MCP access.** Everything in this positioning depends on it. Highest impact.
2. **Get listed** in the Claude and ChatGPT connector directories, with one-tap connect.
3. **Make the demo video**: say it into Storelah, ask two different AIs, both answer from the same data.
4. **Put "connect your AI" in onboarding** and track connected users, queries per week and their retention.
5. **Write the access page**: which AIs can read what, how to revoke, export and delete.
6. **Rewrite the storelah.com hero** around "Tell it once, every AI knows" once MCP is live; until then say "soon".
