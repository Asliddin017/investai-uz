import { useEffect, useRef } from "react";
import { MSIcon } from "@/components/ui";

/** A filter set from outside the page (a dashboard chart link) that has no control of its own. */
export type ExtraFilter = { kind: string; value: string; label: string };

/**
 * Applies filters passed in the address once, when the page opens from a link
 * (e.g. /plans?stage=approved), then tidies the address back to the bare path.
 */
export function useUrlFilters(apply: (params: URLSearchParams) => void) {
  const applyRef = useRef(apply);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.size === 0) return;
    applyRef.current(params);
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);
}

/** Reads one of the given extra filter kinds from the address, with its human label. */
export function extraFromParams(params: URLSearchParams, kinds: Record<string, string>): ExtraFilter | null {
  for (const [kind, title] of Object.entries(kinds)) {
    const value = params.get(kind);
    if (value) return { kind, value, label: `${title}: ${params.get("label") || value}` };
  }
  return null;
}

export function ExtraFilterChip({ filter, onClear }: { filter: ExtraFilter; onClear: () => void }) {
  return (
    <button
      type="button"
      onClick={onClear}
      title="Filtrni olib tashlash"
      className="flex items-center gap-1 rounded-full border border-primary/40 bg-primary-soft px-3 py-1.5 text-sm text-primary"
    >
      {filter.label}
      <MSIcon name="close" className="text-[16px]" />
    </button>
  );
}
