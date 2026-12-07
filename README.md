# Best Pictures

The 25 best movies of the past 12 months, picked by an AI curator.

This started as a fork of [sjlu/popular-movies](https://github.com/sjlu/popular-movies)
by Steven Lu. `best-pictures.json` keeps **the same JSON format**, so anything that read the
StevenLu lists can point at it.

## Usage

```
https://movies.mickschroeder.com/best-pictures.json
```

- Updated nightly. Poll at most once a day.

## Files

| File                                                                      | Contents                                                                       |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [best-pictures.json](https://movies.mickschroeder.com/best-pictures.json) | The current standings: 25 movies, best first                                   |
| `best-pictures-YYYYMMDD.json`                                             | One night's standings in the same format, e.g. `best-pictures-20261123.json`   |
| `best-pictures-YYYY.json`                                                 | The best movies released that year, best first, e.g. `best-pictures-2026.json` |

`best-pictures.json` is a JSON array of:

```json
{
  "title": "The Quiet Man",
  "tmdb_id": 3109,
  "imdb_id": "tt0045061",
  "poster_url": "https://image.tmdb.org/t/p/w500/u3B1hVKHE56yBRoxF3Nk9uxHdYN.jpg",
  "genres": ["romance", "comedy", "drama"]
}
```

`best-pictures-YYYYMMDD.json` is each night's `best-pictures.json`, kept under its date (UTC) like Steven Lu's `movies-YYYYMMDD.json`.

`best-pictures-YYYY.json` is every movie released that year that has been in the standings, best first, and is what the site's year page shows. It's rewritten nightly, so a year keeps changing while its movies are still ranked (into the next year for late releases). From 2026, when this site began ranking its own, movies are ordered by their standing score, which settles into a final score once a movie is a year old. Earlier years are ordered by their nights in Steven Lu's lists: #1 earns 25 points a night, the last spot 1, totalled over the movie's whole run.

All three formats are the contract and won't change.

Every night from Dec 2, 2019, until this site started ranking its own is backfilled from [Steven Lu's dated lists](https://github.com/sjlu/popular-movies#usage) (15 recent movies, his order; lists before 2023 have only IMDb ids, so TMDB ids are looked up). Nights missing from his archive (for example Oct 25, 2025–Jan 21, 2026 and Mar 11–May 24, 2026) have no file. The backfill runs once, on the first run with `--new-history`.

### Site data

The site keeps its own working data under `data/`. It isn't a contract and may change; use the files above instead.

| File                 | Contents                                                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `data/rankings.json` | Every night's TMDB ids, best first, oldest night first; Steven Lu's nights have `"source": "stevenlu"`                              |
| `data/movies.json`   | Every movie that has been in the standings, by TMDB id: title, IMDb id, poster, release date, genres, runtime, trailer, ratings     |
| `data/scores.json`   | Each movie's standing score after the latest night, which tomorrow's ranking starts from; a movie that left the pool keeps its last |
| `data/log.json`      | What the AI curator added and removed, oldest first, with its note on each movie added and why each one left                        |

## How it works

The repo is one Astro + shadcn site with the data pipeline as a build step:

```
pipeline/   nightly data: TMDB + MDBList + AI curator -> public/best-pictures*.json, public/data/
src/        the site (Astro pages, React islands, shadcn components)
public/     static files copied as-is (llms.txt, robots.txt, and the latest data once built)
```

1. `pnpm build:data` ([`pipeline/build.ts`](pipeline/build.ts)) does the work:
   - History - Downloads `data/` (rankings, movie details, scores, log) from the live site.
   - Gather - Gets movies from TMDB first released in the last 365 days (re-releases of older movies are left out). Movies on the list are looked up directly if the search misses them.
   - Enrich - Adds ratings from MDBList.
   - Score - The AI scores every movie with at least 500 TMDB votes or 15,000 IMDb votes from 0 to 100.
   - Rank - Each movie's standing score becomes 25% tonight's score and 75% last night's
     standing (`SMOOTHING` in `pipeline/config.ts`); a new movie starts at its first score. This sets the
     order of the list, but not which movies are on it.
   - Edit - The list starts as last night's, minus movies that turned a year old. The AI curator sees it, the 15
     highest-scored movies off it and its own recent log, fills any open spots, and swaps up to three movies if it has clearly
     better picks ([`edit-list.md`](pipeline/prompts/edit-list.md)). Most nights nothing changes. The code skips any change that breaks the rules, and if
     this step fails nothing is swapped and open spots go to the highest-scored movies.
   - Notes - The AI curator writes a short note on each movie that joined ([`curator-notes.md`](pipeline/prompts/curator-notes.md)). If this step fails the lists still go out, and the notes are written the next night.
   - Write - Checks everything, then writes `best-pictures.json`, every night's `best-pictures-YYYYMMDD.json`, every `best-pictures-YYYY.json` and `data/` to `public/`.
2. `pnpm build` builds the site into `dist/`: the current standings (`/`), a page for each year (`/year/{year}/`) and one listing them (`/year/`), the AI curator's log of what joined and left, and why (`/updates/`), an about page with the JSON feeds (`/about/`), and a page for
   every movie that has been in the standings (`/title/{tmdb_id}-{title}/`): its year as a short joyplot of the movies that joined around it, its own ridge in bold
   and its release, first, best and latest nights pinned on it, plus links to TMDB, IMDb, Letterboxd, MDBList, Rotten Tomatoes, Metacritic and Trakt.
   Without `public/best-pictures.json` (local dev, CI) it uses the live file instead.
3. The `publish` GitHub Actions workflow runs both nightly and deploys `dist/` to
   Cloudflare. If any check fails, nothing is deployed and the
   previous day's files stay live. If `data/` can't be downloaded the
   build fails rather than start over. For the very first run, start the
   workflow by hand with **new_history** checked (locally: `pnpm build:data --new-history`).
4. `pnpm sync:lists` ([`pipeline/sync-lists.ts`](pipeline/sync-lists.ts)) then copies the live
   `best-pictures.json` and year files, in order, to the lists in
   [`pipeline/lists.json`](pipeline/lists.json) on [MDBList](https://mdblist.com/lists/mick_schroeder/mick-schroeders-current-best-pictures)
   and [TMDB](https://www.themoviedb.org/list/8719892). It runs last, so a failure there never holds
   back the site. A file that isn't live yet is skipped, so next year's list fills on Jan 1, and an empty
   or broken file is refused rather than emptying the lists. The about page links every list from
   `lists.json`. To add a list, create it and add it to `lists.json`:
   - MDBList: a static list, as `{username}/{list-slug}` from its URL. Uses `MDBLIST_KEY`.
   - TMDB: the number in the list's URL. Writing needs a v4 user access token, the `TMDB_LIST_TOKEN`
     secret. Get one with your API Read Access Token (TMDB settings → API):
     `POST https://api.themoviedb.org/4/auth/request_token`, approve it at
     `https://www.themoviedb.org/auth/access?request_token=...`, then
     `POST https://api.themoviedb.org/4/auth/access_token` with `{"request_token": "..."}`.
5. The AI's instructions are in [`pipeline/prompts/`](pipeline/prompts/): `rank-movies.md` (scoring), `edit-list.md` and `curator-notes.md`.

## Deploy

The site is static files on [Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/)
(free plan), set up in [`wrangler.jsonc`](wrangler.jsonc) and deployed by the
`publish` workflow with `wrangler deploy`. Each deploy replaces every file, which is why
the build writes every night's dated list. Cloudflare keeps earlier versions; roll back
a bad night with `pnpm exec wrangler rollback`. One-time setup:

1. `mickschroeder.com`'s DNS is on Cloudflare. Delete the `movies` DNS records there
   (they point at the old CloudFront distribution), or the first deploy can't attach
   the custom domain.
2. Create an API token from the **Edit Cloudflare Workers** template.
3. In the GitHub repo under **Settings → Secrets and variables → Actions**, add:

   | Kind                | Name                    | Value                                       |
   | ------------------- | ----------------------- | ------------------------------------------- |
   | Secret              | `CLOUDFLARE_API_TOKEN`  | the token from step 2                       |
   | Secret              | `CLOUDFLARE_ACCOUNT_ID` | your Cloudflare account id                  |
   | Secret              | `TMDB_KEY`              | your TMDB API key                           |
   | Secret              | `MDBLIST_KEY`           | your MDBList API key                        |
   | Secret              | `ANTHROPIC_API_KEY`     | your Anthropic API key                      |
   | Secret              | `TMDB_LIST_TOKEN`       | TMDB v4 user access token, for `sync:lists` |
   | Variable (optional) | `ANTHROPIC_MODEL`       | defaults to `claude-haiku-5-5`              |

4. Run the **publish** workflow from the Actions tab. The first deploy creates the
   Worker and attaches `movies.mickschroeder.com`. Check
   `https://movies.mickschroeder.com/best-pictures.json`.

Response headers (security, caching, CORS for the JSON) are in
[`public/_headers`](public/_headers). The free plan allows 20,000 files per
deployment. To try the built site locally on Cloudflare's runtime:
`pnpm build && pnpm exec wrangler dev`.

## Develop

Requires Node.js 24 and pnpm (`corepack enable`).

```bash
pnpm install
```

```bash
pnpm dev
```

`pnpm dev` and `pnpm build` need no keys. To build tonight's data, create a `.env` file:

```
TMDB_KEY=
MDBLIST_KEY=
ANTHROPIC_API_KEY=
# Optional, for pnpm sync:lists
TMDB_LIST_TOKEN=
```

```bash
pnpm build:data
```

Before committing:

```bash
pnpm check
```

It runs Prettier, ESLint, `astro check` and the tests (the TMDB/MDBList tests run only when their keys are set).

### Stack

This repo is the template for Mick Schroeder's other sites:

- [Astro](https://astro.build) static output, React islands only where something is interactive
- [shadcn/ui](https://ui.shadcn.com) Luma style on Base UI, black and white like its icon, Lucide icons, Helvetica (Inter Tight where it isn’t installed)
- TypeScript everywhere; Node runs `pipeline/` and `test/` directly (type stripping)
- Pieces meant to be shared across sites live in `src/components/site/`
- `.mcp.json` adds the Astro Docs and shadcn MCP servers for AI coding agents

Add shadcn components with `pnpm dlx shadcn@latest add <name>`.

### Settings

The date window, vote minimums, list size and model effort are constants in
`pipeline/config.ts`; edit them there. The model can be changed without a code change
by setting `ANTHROPIC_MODEL` in `.env` or as a GitHub Actions variable
(default `claude-haiku-5-5`).

Set `SITE_URL` to download history from somewhere else.

## Credits

This product uses the TMDB API but is not endorsed or certified by TMDB.

## License

MIT
