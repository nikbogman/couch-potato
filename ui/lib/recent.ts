// Explore's "Recent": titles and people opened from search on this phone, newest first. Per device (localStorage).
import { useCallback, useSyncExternalStore } from "react";

export type Recent = { kind: "movie" | "tv" | "person"; id: number; name: string };

const KEY = "couch.recent";
/** Enough to find the last few things again; older ones fall off. */
export const MAX_RECENT = 8;

const same = (a: Recent, b: Recent) => a.kind === b.kind && a.id === b.id;

/** Puts `r` first, dropping an earlier copy of it and anything past MAX_RECENT. */
export const remember = (list: Recent[], r: Recent) => [r, ...list.filter((x) => !same(x, r))].slice(0, MAX_RECENT);
export const forget = (list: Recent[], r: Recent) => list.filter((x) => !same(x, r));

/** Whatever was stored, keeping only well-formed entries (storage is shared with older builds and can be edited). */
export function parse(raw: string | null): Recent[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(v)) return [];
    return v
      .filter(
        (x): x is Recent =>
          typeof x === "object" && x !== null && ["movie", "tv", "person"].includes(x.kind) && Number.isInteger(x.id) && typeof x.name === "string",
      )
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

const listeners = new Set<() => void>();
let cache: { raw: string | null; list: Recent[] } | null = null;

function read(): Recent[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {}
  if (cache?.raw !== raw) cache = { raw, list: parse(raw) };
  return cache.list;
}

function write(list: Recent[]) {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function useRecent() {
  const list = useSyncExternalStore(subscribe, read, () => []);
  return {
    list,
    add: useCallback((r: Recent) => write(remember(read(), r)), []),
    remove: useCallback((r: Recent) => write(forget(read(), r)), []),
    clear: useCallback(() => write([]), []),
  };
}
