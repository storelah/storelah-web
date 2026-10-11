# UI libraries to reach for (before building from scratch)

Use these before hand-rolling a component, effect or animation. Pick the one that fits, keep the brand restraint from `design-system.md` (off-white, ink, one storelah blue, Manrope), and note in the PR which library a piece came from.

| Library | Use it for | Notes |
| --- | --- | --- |
| [React Bits](https://reactbits.dev/) | Backgrounds and effects on components (Silk, Grainient, GlassSurface, GradualBlur, SplitText, TextType, RotatingText, AnimatedContent, FadeContent, CountUp, LogoLoop) | Install per component: `npx shadcn@latest add @react-bits/<Name>-TS-TW`. Mark files using them `"use client"`. Load WebGL ones (Silk, Grainient, Orb) with `next/dynamic` and `ssr: false`; pause them off-screen. Some components already live in `src/components/reactbits/`. |
| [anime.js](https://animejs.com/documentation/) | Overall choreography: timelines, staggers, scroll-linked sequences | Prefer it for multi-step sequences instead of chaining CSS keyframes. Animate transform and opacity only. |
| [UI Arc](https://uiarc.dev/components/) | Chart designs (bars, rings, sparklines, stat tiles) | For marketing visuals and app components that need a polished chart look. |
| [Magic UI](https://magicui.design) | Device mockups (iPhone, Safari/browser frames) and marketing sections | Use its iPhone and browser frames to show real app screenshots instead of drawing devices by hand. |

## Rules
- Respect `prefers-reduced-motion`: no pinning, no WebGL, no flying elements; short fades and final states.
- Motion stays calm: one orchestrated moment per section, 400–700 ms, ease-out, no bouncy text.
- Keep text as real DOM text; images via `next/image`.
