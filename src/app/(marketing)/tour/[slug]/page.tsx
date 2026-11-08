import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TemplateFlow } from "@/components/landing/TemplateFlow";
import { TOURS, tourOf } from "@/lib/landing";

/**
 * A template's tour, opened from the landing's "Our templates." cards: its whole flow, opening and closing on the mesh
 * gradient, its phone keeping up with each line (TemplateFlow.tsx). Public, as the landing is; the app's own template
 * pages (/templates/[slug]) are for members. The way back: "← storelah" over the first line, and a row after the last
 * with all the templates and the next one.
 */
export const dynamicParams = false;
export const generateStaticParams = () => TOURS.map((t) => ({ slug: t.slug }));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const tour = tourOf((await params).slug);
  if (!tour) return {};
  return { title: `${tour.name} template`, alternates: { canonical: `/tour/${tour.slug}` } };
}

export default async function TourPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tour = tourOf(slug);
  if (!tour) notFound();
  const next = TOURS[(TOURS.indexOf(tour) + 1) % TOURS.length];
  return (
    <>
      <header className="tbar">
        <Link href="/#templates" aria-label="Back to storelah">
          ← storelah
        </Link>
      </header>
      <main>
        <h1 className="sr-only">{tour.name} template: how it works</h1>
        <TemplateFlow tour={tour} />
        <nav className="endrow" aria-label="More templates">
          <Link href="/#templates">← All templates</Link>
          {next !== tour && (
            <Link className="next" href={`/tour/${next.slug}`}>
              {next.name} template →
            </Link>
          )}
        </nav>
      </main>
    </>
  );
}
