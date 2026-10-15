import { useQuery } from "@tanstack/react-query";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

/** GET /api/templates: the published gallery (`templates`) and the reader's own (`mine`). */
export function useTemplates() {
  return useQuery({ queryKey: qk.templates, queryFn: () => apiFetch<ResponseOf<"templates">>(routes.templates()) });
}
