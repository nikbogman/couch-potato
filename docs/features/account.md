---
covers: server/auth/pages.ts, server/auth/routes.ts, server/auth/accounts.ts, ui/pages/Settings.tsx, ui/pages/PairTv.tsx, ui/pages/TvSettings.*, ui/pages/Invite.tsx, ui/pages/Account.module.css, ui/components/WatchOn.*
checked: 2026-12-28
---
# Account and TVs

Sign in on one phone, pair any number of TVs with it, and invite friends.

## What it does

- Signed out, the phone gets the sign-in page and a TV gets the pairing page, whatever they open.
- **Pairing page:** a QR code, the same code in letters, and the time left. A code lasts 5 minutes.
- **Phone, Settings:** the account, each TV with "Connected" or "Off", Rename and Unpair, "Pair a TV" (or "Pair another TV"), "Invite a friend" (owner only), Change password, "Sign out of this phone".
- **TV, Settings:** whose lists it shows, this TV's name, whether the phone is connected, and "Unpair this TV", which asks to confirm first.
- **Cast** on the phone lists "This phone" and the TVs. An open one can be chosen, and Play then names it.
- Signing in on a second phone signs the first one out. The TVs stay paired.

## Ways to reach it

- Phone: the initial at the top of Home, or `/remote/settings`. Pairing: `/remote/pair`. Inviting: `/remote/invite`.
- TV: the initial in the top bar, or `/settings`.

## Proof it works

- A wrong password says "Wrong name or password." and keeps the name.
- Pair a TV named "Sofa" as in the [README](README.md). The TV opens Home, and the phone's Settings shows Sofa as Connected.
- On the phone press Cast and choose Sofa: the button now says Sofa, and a film's page says "Watch on Sofa" and "Play on Sofa", or "Resume on Sofa" for a started one.
- A wrong code of 6 letters says "That didn’t work".
- Unpair Sofa on the phone: the TV goes back to a pairing code by itself, and Settings no longer lists it.
- Invite a friend gives a link. Opening its path on a new screen asks for a name and a password.

## Traps

- Rename and Unpair ask in a browser dialog. A check can only accept it as it is, so Rename keeps the name and can't be tested.
- More than 20 tries at signing in, pairing or joining in a minute are refused for a while.
- A phone and a TV need separate screens: each has its own sign-in.
