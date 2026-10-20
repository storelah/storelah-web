import { TEMPLATES_INTRO } from "@/components/templates/links";
import { PageTitle } from "@/components/ui";

/**
 * The gallery while it renders: its title at once and placeholder cards in the grid's shape (the name and its line,
 * then a 16:10 picture), so a click on Templates answers immediately.
 */
export default function TemplatesLoading() {
  return (
    <div className="space-y-8" aria-busy>
      <PageTitle sub={TEMPLATES_INTRO}>Templates</PageTitle>
      <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="animate-pulse space-y-3">
            <div className="space-y-2 px-0.5">
              <div className="h-4 w-1/2 rounded-full bg-surface-2" />
              <div className="h-3 w-2/3 rounded-full bg-surface" />
            </div>
            <div className="aspect-[16/10] w-full rounded-[var(--radius-sm)] border border-line-strong bg-surface" />
          </div>
        ))}
      </div>
    </div>
  );
}
