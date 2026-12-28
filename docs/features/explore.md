---
covers: ui/pages/PhoneExplore.tsx, ui/pages/PhoneExplore.module.css, ui/pages/Search.tsx, ui/pages/Search.module.css, ui/pages/Person.tsx, ui/pages/Person.module.css, ui/components/TrendingRow.tsx, ui/lib/recent.ts, server/api/search.ts, server/api/credits.ts
checked: 2026-12-27
---
# Explore

Find a film, series or person, or look around.

## What it does

- Results appear while typing, without pressing Enter.
- **Phone, before typing:** large cards "Trending this week", "Browse by genre" (Crime, Comedy, Sci-fi, Documentary) and "Trending films". Films, Series and People show one kind.
- **Phone, in the empty field:** recently opened results, popular people, and ideas to try.
- **Phone, results:** Films, Series and People with a count each. A row has a bookmark that adds the title to To watch, or shows a check or heart if it is already in Watched or Favourites. A person who fits the search best is shown first as "Top result".
- **TV:** a large field over "Trending movies" and "Trending TV". Results are people first, then a grid of posters.
- A poster of a title in one of the lists has an outline in that list's colour.
- A person's page shows who they are and what they acted in or made.

## Ways to reach it

- Phone: the Explore tab, or `/remote/search`.
- TV: Explore or the magnifier in the top bar, the slash key, or `/search`.
- `?q=dune` opens a search directly.

## Proof it works

- Search "matrix": The Matrix (1999) is listed and shown as a favourite.
- Search "zendaya" on the phone: she is the Top result, and her page lists her films and series.
- Phone: search "dune", press the bookmark of a result. It fills, and the title is on top of To watch, also after a reload.
- Search "qqzzxxyy": "No results for “qqzzxxyy”."
- Phone: open a result, go back to Explore, clear the field and tap it: the result is under Recent.

## Traps

- Everything here comes from TMDB: don't expect certain trending titles.
- Recent is kept on the phone itself, not in the account.
