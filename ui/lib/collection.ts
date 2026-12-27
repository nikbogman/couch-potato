// Client for /api/collection (server/collection): the To watch, Watched and Favourites lists.
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { SearchResult } from "./api";

export type MediaType = SearchResult["mediaType"];
export type Status = "to_watch" | "watched";
export type List = Status | "favourites";
export type Entry = { status: Status | null; favourite: boolean; watchedAt: number | null };
export type ListItem = SearchResult & { addedAt: number; watchedAt: number | null; favourite: boolean };
export type ListPage = { items: ListItem[]; total: number; matching: number; nextOffset: number | null };
export type Change = { status: Status | null } | { favourite: boolean };

export const LIST_LABELS: Record<List, string> = { to_watch: "To watch", watched: "Watched", favourites: "Favourites" };

/** Which kind of title a list shows: everything, only films or only series. */
export type Kind = "all" | MediaType;
type Page = { title?: string; oldestFirst?: boolean; offset?: number; kind?: Kind };

export function listUrl(list: List, { title = "", oldestFirst = false, offset = 0, kind = "all" }: Page = {}) {
  const q = new URLSearchParams({ list, order: oldestFirst ? "oldest" : "newest", offset: String(offset) });
  if (title.trim()) q.set("title", title.trim());
  if (kind !== "all") q.set("type", kind);
  return `/api/collection?${q}`;
}

async function json<T>(res: Response, what: string): Promise<T> {
  if (!res.ok) throw new Error(`Couldn't ${what}`);
  return (await res.json()) as T;
}

export const fetchList = async (list: List, page: Page = {}) =>
  json<ListPage>(await fetch(listUrl(list, page)), "load the list");

export const fetchEntry = async (mediaType: MediaType, id: number | string) =>
  json<Entry>(await fetch(`/api/collection/${mediaType}/${id}`), "load the list status");

export async function changeEntry(mediaType: MediaType, id: number | string, change: Change) {
  const res = await fetch(`/api/collection/${mediaType}/${id}/${"status" in change ? "status" : "favourite"}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(change),
  });
  return json<Entry>(res, "save");
}

/** The three toggles' change: pressing the active one clears it (Watched clears to "not in lists", Favourite to just Watched). */
export function toggle(entry: Entry, pressed: List): Change {
  if (pressed === "favourites") return { favourite: !entry.favourite };
  return { status: entry.status === pressed ? null : pressed };
}

const KEY = ["collection"] as const;

/** For changes the server makes to the lists by itself (finishing a title adds it to Watched). */
export const invalidateCollection = (qc: QueryClient) => qc.invalidateQueries({ queryKey: KEY });

export function useEntry(mediaType: MediaType, id: number | string) {
  return useQuery({ queryKey: [...KEY, "entry", mediaType, String(id)], queryFn: () => fetchEntry(mediaType, id) });
}

/** Which list each listed title is in, keyed "movie-603" (Favourites over Watched over To watch). One small fetch shared by every card. */
export function useMarks() {
  return useQuery({
    queryKey: [...KEY, "marks"],
    queryFn: async () => {
      const res = await fetch("/api/collection/marks");
      if (!res.ok) throw new Error("Couldn't load your lists");
      return (await res.json()) as Record<string, List>;
    },
    staleTime: 60_000,
  });
}

/** One mutation for all three toggles; every list (and the card outlines) refetches afterwards. */
export function useChangeEntry(mediaType: MediaType, id: number | string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (change: Change) => changeEntry(mediaType, id, change),
    onSuccess: (entry) => {
      qc.setQueryData([...KEY, "entry", mediaType, String(id)], entry);
      return Promise.all([qc.invalidateQueries({ queryKey: [...KEY, "list"] }), qc.invalidateQueries({ queryKey: [...KEY, "marks"] })]);
    },
  });
}

export function useList(list: List, { title = "", oldestFirst = false, kind = "all" as Kind } = {}) {
  return useInfiniteQuery({
    queryKey: [...KEY, "list", list, title.trim(), oldestFirst, kind],
    queryFn: ({ pageParam }) => fetchList(list, { title, oldestFirst, kind, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  });
}
