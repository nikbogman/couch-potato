<div align="center">

<img src="ui/icons/icon.svg" width="88" alt="">

# couch potato

Tracks the films and series I watch, and turns my monitor into a TV I can run from the couch.

![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-F38020?logo=cloudflareworkers&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-E36002?logo=hono&logoColor=white)
![React 19](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![Bun](https://img.shields.io/badge/Bun-000000?logo=bun&logoColor=white)

</div>

## Why I built it

I watch a lot of films and series, and I wanted one place to track what I've seen, what I loved and what to watch next.

I also live in a small studio with a PC and a monitor instead of a TV. I wanted the couch experience anyway, without getting up to reach for the mouse. So the app looks like a TV, and my phone is the remote.

![Pressing pause on the phone sends a message through a Cloudflare Worker to the big screen across the room.](docs/diagrams/remote.svg)

## What it does

- **Tracks what I watch.** I keep lists of what to watch, what I've watched and my favourites. Finished films and series move to Watched by themselves.
- **Remembers where I stopped.** Every film and episode opens where I left off.
- **Turns my phone into the remote.** I search, cast, pause and seek from it.
- **Moves between screens.** Playback goes from phone to monitor and back without losing its place.
- **Works from the couch.** The big screen also runs on a controller, or on a TV remote through [telly](https://github.com/nikbogman/telly).
- **Pairs with a QR code.** There is nothing to type on the big screen.

## How it works

One Cloudflare Worker serves the app and its API. A Durable Object passes messages between the phone and the big screen, and D1 stores my lists and progress.

A film can start on the phone and carry on at the same point on the big screen.

![A film starts on the phone, moves to the big screen at the same position, and the phone becomes the remote, with every message passing through a Cloudflare Durable Object.](docs/diagrams/handoff.svg)

Players are pluggable. The repo includes [one for films on a home server](embed-service/README.md), and my own build uses others that aren't part of this repo.

Read more in [Architecture](docs/architecture.md) and [Setup](docs/setup.md).

## Credits

Film and series data comes from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
