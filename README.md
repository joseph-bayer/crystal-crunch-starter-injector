# Crystal Crunch Starter Injector

Start Pokémon Crystal Crunch with the partner you want: any of the game's Pokémon, in any form,
plain, shiny or alternate shiny, or a Pokémon of your own, either a whole new line or a new member
of an existing one (Piloswine → Mamoswine).

**Use it here: <https://joseph-bayer.github.io/crystal-crunch-starter-injector/>**

It's a web page that works on your own patched ROM, in your browser: nothing is uploaded. Load
the ROM, choose or make your starter, fix anything the page points out, and download the injected
ROM. Start a new game to meet your partner. Get the patch from
[Crystal Crunch's releases](https://github.com/joseph-bayer/crystal-crunch/releases/latest).

The page is published to GitHub Pages by `.github/workflows/pages.yml` on every push to `main`:
it typechecks, tests and builds, then publishes `web/dist/`. The repository's Pages source must be
set to "GitHub Actions" (Settings > Pages) once.

Injecting needs a freshly patched ROM of a release this tool knows (it checks the SHA1). A ROM
that already has a starter injected is refused: patch a fresh copy instead.

## Packs

Everything you enter for one injection is a **pack**: one `.zip` you can save, share and load again.

```
pack.json                    what kind of pack, the starter, the rival's line, credits
species/<id>.json            one per new species: stats, types, moves, evolutions, Pokédex, cry, colors
art/<id>/front.png           front pic: 40, 48 or 56 px wide; animation frames stacked below the first
art/<id>/back.png            back pic, 48x48
art/<id>/icon.png            party icon, two 16x16 frames stacked; also the overworld sprite
art/<id>/footprint.png       16x16, black and white
anim/<id>/anim.asm           optional front animation (none, the still pic, if absent)
anim/<id>/anim_idle.asm      optional idle animation (none if absent)
cries/<id>.asm               optional custom cry, in the game's cry note format
```

A pack is one of three kinds:

- **existing**: one of the game's 251 as your starter. `pack.json` alone.
- **new-line**: up to 5 new species, one of them your starter.
- **extension**: new species added to any of the game's lines: new evolutions after any of its
  species (Piloswine → Mamoswine, Eevee → Sylveon), or a new first stage before it (Azurill before
  Marill).

The game's own values are named by their constants (`PSYCHIC_TYPE`, `GENDER_F50`, `MOON_STONE`,
`CRY_NATU`). `fixtures/` holds four worked examples, with placeholder art drawn by
`scripts/placeholder-art.ts` until real sprites replace it: the Ralts line (a new line), Mamoswine
(a line's new last stage), Sylveon (Eevee's line split) and Azurill (a new first stage before
Marill).

## Checks

`src/core/validate.ts` checks a pack against one release's game data, and names the file, field,
line or pixels of every problem it finds. Among them:

- names and nicknames fit and use only characters the game has;
- every type, move, item and cry is one the game has (Gen 2 has no Fairy type);
- levels go in order, every species is joined to its line (EV yield, catch rate, base experience
  and wild held items aren't the pack's: the injector sets them);
- art is the right size, has room in its palette (a pic and its back share white, black and two
  colors, judged by the Game Boy's 5-bit colors as the build does) and no soft, half-clear edges;
  a fully clear background counts as white;
- custom cries and animations use only the commands the game's own do, within their ranges;
- the starter's form, shine, gender and DVs agree with each other and with the species;
- everything fits the room each new species slot has in the ROM: front art of at most 165
  different tiles over at most 10 frames, 25 level-up moves, 6 evolutions, 10 egg moves, and
  custom cries and animations of the game's own longest lengths.

## Injecting

`src/core/inject.ts` writes a pack into the ROM, by the release's injection map. Each new species
takes a slot (`NEW_MON_1` onward, in the pack's order): its fixed rows (name, stats, palettes,
footprint...) are rewritten, and everything else goes into room the release keeps empty for that
slot. Pics are converted as the game's build converts them (`src/core/gfx.ts`, checked against
the build's own output for every Pokémon) and stored with literal-only compression. Nothing is
written outside the bytes the map allows; then the ROM's global checksum is fixed.

## Game data

`data/<release>/` is each release's data, written by crystal-crunch's
`utils/export_injector_data.py --rom pokecrystal.gbc`:

- `game.json`: types, moves, items, every species with its forms, stats and moves, and the rest
  the checks and the page need. Its numbers come from the assembler itself, so they can't drift
  from the build.
- `inject.json`: the injection map of that release's ROM: its SHA1, where every table's rows and
  every slot's room are, and which bytes an injection may change (crystal-crunch's
  `utils/injection_map.py`, which `make release` also runs).
- `art/`: the game's own pics and icons, for the page's previews. Only the files that are new
  or changed since the previous release are stored; for each file, `game.json` names the release
  whose `art/` holds it. So an older release's folder must stay, even once the page no longer
  loads it.

## Commands

Node 22.18 or later.

```sh
npm install
npm test                                   # the tests (the injection ones need a built crystal-crunch beside this folder)
npm run typecheck
npm run dev                                # the page, served from the source while you work on it
npm run build                              # the page, built into web/dist/ with the release data
npm start                                  # serves the built page (web/dist/) locally, as GitHub Pages will
node src/cli/main.ts validate <pack folder or .zip> [--release 2.1.1]
node src/cli/main.ts preview  <pack folder or .zip> [-o sheet.html]
node src/cli/main.ts zip      <pack folder> [-o pack.zip]
node src/cli/main.ts inject   <pack folder or .zip> --rom <patched .gbc> [-o out.gbc] [--map inject.json]
```

crystal-crunch's `tests/test_injector.py` runs `inject` on its test ROM and plays the result.
