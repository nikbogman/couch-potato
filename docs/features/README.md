# Feature map

What each screen does and how to see that it works. lazyass follows it to try changes in the running app. `bun scripts/verify.ts` starts the app with the data below.

## Signing in

The test account is `tester`, password `sofa-1234`. It exists only in the database the script makes.

- **Phone:** open `/remote`. Fill in Name and Password, press Sign in.
- **TV:** a TV has no password; a signed-in phone pairs it.
  1. On the TV open `/`. It shows a code of 6 letters and numbers.
  2. On the phone open `/remote/pair`, type the code, press Next, name the TV and press Approve.
  3. The TV opens its home by itself within a few seconds.

## Screens

| Screen | Size | Control | Paths |
|---|---|---|---|
| Phone | 390x844, touch | taps | under `/remote` |
| TV | 1920x1080 | arrow keys, Enter, Escape for back | everything else |

The same pages serve both, with their own layout. A phone that opens a TV path is sent to `/remote`, and a TV the other way.

## Sample data

| Title | List | Progress |
|---|---|---|
| Inception (film) | To watch, added yesterday or a few days ago | 4000 of 8880 seconds |
| Breaking Bad (series) | To watch, added before Inception | season 1 episode 2, 1200 of 2880 seconds |
| The Matrix (film) | Watched, and a Favourite | |
| Forrest Gump (film) | Watched | |

Details, cast, trending and search come live from TMDB, so those titles change from day to day.

## Features

- [Home](home.md): continue watching, to watch, recommendations.
- [Lists](lists.md): to watch, watched, favourites.
- [Title page](title.md): a film or series, its list buttons and episodes.
- [Explore](explore.md): search, trending, genres, people.
- [Account and TVs](account.md): sign in, pair, rename, unpair, settings.

## Can't be tested here

- **Playing a video**, and what follows from it (saving the position, moving to Watched at 90%, the mini player while a film runs): the players are other sites that a check can't reach. The player page opens, but the video stays empty.
- Controllers and the Bluetooth remote. The arrow keys use the same code.
