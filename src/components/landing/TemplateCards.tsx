/**
 * "Our templates.": one row of tall cards, as tall as the screen allows, running off the right edge and scrolling
 * sideways. A ready template's card is its app as it opens (the top four fifths, fading out where the card cuts it)
 * over its name and an arrow, and opens that template's tour; one still to come is a light outline that says so.
 */
import Image from "next/image";
import Link from "next/link";
import { TEMPLATE_SOON, TEMPLATES_TO_COME, TOURS } from "@/lib/landing";

export function TemplateCards() {
  return (
    <ul className="tcards" aria-label="Templates">
      {TOURS.map((t) => (
        <li key={t.slug} className="tcard-slot">
          <Link href={`/tour/${t.slug}`} className="tcard">
            <span className="tcard-img">
              <Image src={t.card} alt="" fill sizes="(min-width: 768px) 340px, 76vw" className="object-cover object-top" />
            </span>
            <span className="tcard-name">
              {t.name}
              <span className="go" aria-hidden>
                <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 10h12M11 5l5 5-5 5" />
                </svg>
              </span>
            </span>
          </Link>
        </li>
      ))}
      {Array.from({ length: TEMPLATES_TO_COME }, (_, i) => (
        <li key={i} className="tcard-slot">
          <div className="tcard later">{TEMPLATE_SOON}</div>
        </li>
      ))}
    </ul>
  );
}
