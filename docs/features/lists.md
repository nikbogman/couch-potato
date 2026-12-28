---
covers: ui/pages/Lists.tsx, ui/pages/Lists.module.css, ui/lib/added.ts, server/collection/*.ts
checked: 2026-12-27
---
# Lists

Everything kept, in three lists: To watch, Watched and Favourites.

## What it does

- Three counter squares at the top, one per list, with how many titles are in each. Pressing one shows that list. To watch is shown first.
- Films and Series narrow the list and the counters. Pressing the chosen one again shows everything.
- Phone: rows with a poster and one line under the title. To watch says the year and when it was added, and "Series" for a series; Watched says the date.
- TV: a grid of posters, each tagged Movie or Series.
- To watch is sorted by when a title was added, the others by when it was watched, newest first.
- A favourite is always watched too, so it is in both lists.
- While scrolling down a long list, the squares shrink into a bar of pills that stays at the top.

## Ways to reach it

- Phone: the Lists tab, or `/remote/lists`.
- TV: My lists in the top bar, or `/lists`.
- `?list=watched` or `?list=favourites` opens that list; `&type=movie` or `&type=tv` narrows it.

## Proof it works

- The counters say 2 to go, 2 seen, 1 loved.
- To watch: Inception, Breaking Bad. Watched: The Matrix, Forrest Gump. Favourites: The Matrix.
- With Series chosen, the counters say 1, 0 and 0, and Watched says "No series in Watched."
- Change a title on its page and come back: the counters and the lists follow, also after a reload.

## Traps

- With 4 sample titles the page doesn't scroll, so neither the pills nor loading more can be seen without adding titles from Explore.
