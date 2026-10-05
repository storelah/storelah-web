import type { AdminViewServerProps } from "payload";
import type { ReactNode } from "react";
import { DefaultTemplate } from "@payloadcms/next/templates";
import { Gutter } from "@payloadcms/ui";

/**
 * Payload's own page frame (its nav and header) around one of the app's admin pages. `.app-view` scopes the app's
 * design tokens and the few element defaults the pages need (src/app/(payload)/admin.css), so they look as they did
 * without touching Payload's styling. Payload's sign-in (src/payload/auth.ts) already admitted the admin; each page
 * also re-checks with requireAdminPage, so a page can never be reached by a view misconfiguration alone.
 */
export function Shell({ props, title, children }: { props: AdminViewServerProps; title: string; children: ReactNode }) {
  const { initPageResult, params, searchParams } = props;
  return (
    <DefaultTemplate
      i18n={initPageResult.req.i18n}
      locale={initPageResult.locale}
      params={params}
      payload={initPageResult.req.payload}
      permissions={initPageResult.permissions}
      searchParams={searchParams}
      user={initPageResult.req.user ?? undefined}
      visibleEntities={initPageResult.visibleEntities}
    >
      <Gutter>
        <div className="app-view space-y-8 py-8">
          <h1 className="text-3xl font-normal tracking-tight text-ink">{title}</h1>
          {children}
        </div>
      </Gutter>
    </DefaultTemplate>
  );
}

/** The `:id` of a view mounted at "/<section>/:id", from Payload's catch-all segments. */
export function segment(props: AdminViewServerProps, index: number): string {
  const segments = (props.params as { segments?: string[] } | undefined)?.segments ?? [];
  return segments[index] ?? "";
}

/** Payload hands search params over resolved; the pages read them as Next does, as a promise. */
export function asPromise<T>(value: T): Promise<T> {
  return Promise.resolve(value);
}
