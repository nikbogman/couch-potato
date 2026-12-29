---
covers: ui/pages/Home.tsx, ui/pages/Home.module.css, ui/components/UpNextHero.tsx, ui/components/Recommendations.tsx, ui/components/Card.*, server/progress/store.ts
checked: 2026-12-28
---
# Home

The first screen: carry on with something, or pick what's next.

## What it does

- **Continue watching:** a wide card for each unfinished film or series, last watched first, with a progress bar and the time left. A series also says which episode; if that one isn't started yet, it says "Next episode" and has no bar. When there is nothing, it says "Nothing in progress." with a link to Explore.
- **To watch:** poster cards, newest first. Hidden when the list is empty.
- **Recommended for you:** films and series together, each tagged Movie or Series.
- **TV only:** at the top, "From your To watch" shows the newest title in that list, with Play, Watched and More info.
- **Phone only:** the app's mark, a Cast button and the account's initial at the top, and the tabs Home, Lists and Explore at the bottom.
- A card can be removed from Continue watching. The title stays in its list and keeps its progress.

## Ways to reach it

- Phone: open `/remote`, or the Home tab.
- TV: open `/`, or Home in the top bar.

## Proof it works

- Continue watching shows Inception with "1h 22m left", then Breaking Bad with "S1 · E2 · 28 min left".
- To watch shows Inception, then Breaking Bad.
- TV: the top shows Inception. More info opens its page.
- Remove Breaking Bad from Continue watching (✕ on the phone; on the TV, focus its card and press Delete). Only Inception is left, also after a reload. Breaking Bad is still under To watch.

## Traps

- The rows load separately and appear in any order: wait for each one. Recommendations need TMDB.
- Continue watching isn't the To watch list: a title can be in both, as here.
