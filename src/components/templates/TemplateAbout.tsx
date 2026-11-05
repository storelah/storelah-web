/**
 * Above a template's preview, in plain words (templateCopy in describe.ts): its story, one person's use of it (else its
 * "good for" line, else its description, for a template anyone publishes), and "Say it like this", the things to say
 * to it, each as a quote. Only Storelah's featured templates have things to say; with none the section is left out.
 * Side by side on a wide screen, stacked on a phone. A story's **words** are its figures, set in bold, as the phone sets
 * them. No state: renders on the server.
 */
export function TemplateAbout({ story, examples }: { story: string; examples: readonly string[] }) {
  if (!story && !examples.length) return null;
  return (
    <div className="grid gap-x-10 gap-y-7 border-y border-line py-7 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      {story && (
        <p className="max-w-2xl text-base leading-relaxed text-ink text-pretty">
          {story.split("**").map((part, i) => (i % 2 ? <strong key={i} className="font-medium">{part}</strong> : part))}
        </p>
      )}

      {examples.length > 0 && (
        <section className="min-w-0 space-y-3">
          <h2 className="text-xs font-medium text-ink-3">Say it like this</h2>
          <ul className="space-y-2">
            {examples.map((e, i) => (
              <li key={`${i}-${e}`} className="text-base leading-snug text-ink">
                “{e}”
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
