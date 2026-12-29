---
covers: ui/pages/Movie.tsx, ui/pages/Series.tsx, ui/pages/Series.module.css, ui/components/TitleHero.*, ui/components/ListToggles.tsx, ui/components/ListBadge.tsx, ui/components/CastRow.*, server/api/watched.ts, server/api/nextEpisode.ts, server/api/series.ts, server/api/movie.ts
checked: 2026-12-27
---
# Title page

One film or series: what it is, Play, its lists and, for a series, its episodes.

## What it does

- The title, year, length or number of seasons, genre, rating and a short description over a large picture.
- **Play**, or **Resume** with the time left when it was started. A series names the episode, such as "Resume S1 · E2".
- **To watch, Watched, Favourite:** three icon buttons, filled when the title is in that list.
  - To watch and Watched replace each other. Pressing a filled one takes the title out.
  - Favourite also marks it Watched. Taking away Watched takes away Favourite.
- **Phone only:** "Watch on this phone" under Play opens the list of TVs.
- **Series:** a tab per season and its episodes, with a bar on a started one.
  - A check on each episode marks it watched or not. On the TV, Delete does the same for the focused episode.
  - "Mark season watched" marks all that have aired, then reads "Season watched". Pressing it again clears the season.
  - Once every aired episode is watched, the series moves to Watched by itself.
- Below: the cast, then related titles.

## Ways to reach it

- Any card or row in Home, Lists, Explore or a person's page.
- Phone: `/remote/movie/27205`, `/remote/tv/1396`. TV: `/movie/27205`, `/tv/1396`.

## Proof it works

- Inception says Resume and "1h 22m left", with To watch filled.
- The Matrix says Play, with Watched and Favourite filled. Take away Watched: Favourite empties too, also after a reload.
- Breaking Bad opens on season 1 and says "Resume S1 · E2" and "28 min left".
- Mark episode 2 watched: the button becomes "Play S1 · E3", also after a reload.
- TV: on a series, the focus starts on the next episode.

## Traps

- After pressing a list button all three are disabled for a moment. Wait before the next press.
- Marking a season can take a few seconds.
- Phone: a series opens scrolled to the next episode, so "Mark season watched" may be hidden under the season tabs. Scroll up to press it.
- Marking episodes changes Continue watching on Home too.
