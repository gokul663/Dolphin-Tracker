import { useMemo } from "react";
import { useStoreFields } from "@/features/places/api";
import { filterFields } from "@/features/stores/filters";
import type { Project } from "@/lib/api/types";

/** The fields the Stores tab filters on: extra fields marked Filter and the built-in details switched on in Settings. */
export function useFilterFields(project: Pick<Project, "field_schema" | "builtin_filters">) {
  const specs = useStoreFields();
  return useMemo(() => filterFields(project, specs.data), [project, specs.data]);
}
