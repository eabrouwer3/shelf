# Shelf

Send what you're reading on the web to your e-reader, as a clean EPUB built for e-ink.

Shelf is a browser extension (Firefox, Zen, and Chromium browsers), a Claude connector, and a small
server:

- **Any article:** on any page, the extension reads the article the way you see it (Readability,
  so logged-in and script-rendered pages work) and sends it to your Kindle, PocketBook or other
  e-reader, or keeps it for download.
- **Claude:** share a link in a Claude chat and ask Claude to send it to your Kindle (see below).
- **Bundles:** add several pages to a bundle and send them as one book, a chapter each.
- **Series:** when a page links to its siblings as "Name, Part 1", "Part 2"… (or "1 of 5", "#3"),
  Shelf offers the whole series as one book, in order.
- **Feeds:** subscribe to a blog's RSS or Atom feed (the extension spots it on the page); new posts
  arrive once a day as one book.
- **Recipes:** for sites Shelf knows, it offers more than the page: the whole magazine issue,
  Gospel Library book or conference session, FAIR series, or Interpreter volume, read from the
  publisher's own API or EPUB. New recipes are added as they come up (see below).
- **Clean chapters:** one chapter per article, with a plain title (no repeated byline or site name).
- **Sources moved to the back:** citation lists go into a notes section, so you don't have to scroll
  through pages of URLs to reach the next chapter. Each note links back to where you were.
- **Linked pages, your choice:** by default links stay web links, each with a small numbered note
  that shows the address (so readers with no browser can still see where it went). Choose
  **excerpts** or **full** to add the pages Shelf can read (FAIR Answers, Gospel Topics Essays,
  Interpreter articles…) as an appendix, one level deep, each linking back to where you were.
  Links to image files show the image.
- **Scripture pop-ups:** short scripture references open as pop-up footnotes (EPUB 3
  `noteref`), so you read the verse without leaving the page.

The web portal (sign-in, devices, catalog, feeds, tokens) is still there, and so is the CLI.

## Claude connector

The server is also a remote MCP server at `/mcp`, with tools to see what a link can become
(`page_options`), send it (`send_to_ereader`, `send_bundle`), check deliveries, and manage feed
subscriptions. To connect it:

1. In the portal, open **Extension** and create a token. The page shows a connector URL,
   `https://shelf.ebrouwer.dev/mcp/<token>`.
2. **Claude apps:** Settings → Connectors → Add custom connector, and paste that URL. It then works
   on web, desktop and mobile.
   **Claude Code:** `claude mcp add --transport http shelf https://shelf.ebrouwer.dev/mcp --header "Authorization: Bearer <token>"`.
3. Share a link and say "send this to my Kindle". Ask for "the whole series" or "the whole issue"
   when you want more than the page.

The token in the URL is the password: revoke it on the Extension page if it leaks.

## Removing books from a Kindle

Amazon has no API for this (and Shelf only uses email), so removal happens on Amazon's side:

- **On the Kindle:** long-press the book in the library → **Remove download** frees space but keeps
  it in your cloud library; **Delete permanently** (personal documents only) removes it everywhere.
- **On the web:** [Manage Your Content and Devices → Docs](https://www.amazon.com/hz/mycd/digital-console/contentlist/pdocs/dateDsc)
  lets you select many documents and delete them at once. The extension links there.

## Recipes

A recipe is a collection in `src/lib/server/shelf/collections.ts`. Its `match(url)` says when the
extension should offer it, and `build(params)` makes the book.

| Recipe                       | Offered on                                        | Builds                                                              |
| ---------------------------- | ------------------------------------------------- | ------------------------------------------------------------------- |
| `pages`                      | Any page                                          | This page (or a bundle), via a site adapter or the captured article |
| `pdf`                        | A link to a PDF file                              | The PDF as published; Kindle reflows it                             |
| `interpreter-article`        | Interpreter articles                              | The publisher's EPUB, unchanged                                     |
| `liahona`, `friend`, `ftsoy` | A magazine issue or article in the Gospel Library | The whole issue                                                     |
| `gospel-library`             | Other Gospel Library pages                        | The whole book, scripture volume or conference session              |
| `interpreter-volume`         | An Interpreter volume page                        | The publisher's volume EPUB, unchanged                              |
| `fair-ces-rebuttal`          | The series index on FAIR                          | All 69 parts                                                        |
| `book-of-mormon-topic`       | Portal and CLI only                               | A fresh Book of Mormon copy for a study topic                       |

To add one: write a site adapter in `src/lib/server/shelf/sources/` if the site has an API worth
using (a `LinkSource` also makes the site's pages work as single articles and linked pages), then
add a collection with a `match` and a test in `collections.test.ts`.

## Devices

| Device          | How books arrive                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| Kindle          | Send-to-Kindle email. Amazon has no public API, so you add our sender address to your approved list. |
| PocketBook      | Send-to-PocketBook email (`@pbsync.com`).                                                            |
| Kobo            | Dropbox (planned): connect your account and books land in the Rakuten Kobo folder.                   |
| Everything else | Download link or a personal OPDS feed (planned).                                                     |

## Content and permissions

| Source                  | Status                                                     |
| ----------------------- | ---------------------------------------------------------- |
| FAIR                    | Personal builds only until FAIR grants permission.         |
| Interpreter Foundation  | Open (CC BY-NC-ND 4.0; their own EPUBs, text unchanged).   |
| churchofjesuschrist.org | Personal builds only until the Church grants permission.   |
| Any other site          | Captured for your own reading only (`pages` is `private`). |

See [docs/permissions.md](docs/permissions.md) for each publisher's terms and the permission requests.

## Development

Requires [Bun](https://bun.sh) 1.4+ and Docker (for a local Postgres). The extension's own build and
install steps are in [extension/README.md](extension/README.md).

```sh
bun install
cp .env.example .env    # fill in RESEND_API_KEY and BETTER_AUTH_SECRET
docker run -d --name shelf-postgres -p 127.0.0.1:54329:5432 \
  -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=shelf postgres:18-alpine
bun run db:migrate
bun dev                 # http://localhost:5173
```

Building books from the command line:

```sh
bun shelf list                              # available collections
bun shelf build fair-ces-rebuttal           # writes build/books/fair-ces-rebuttal.epub
bun shelf build book-of-mormon-topic --topic "Faith in Jesus Christ"
bun shelf build gospel-library --uri /manual/come-follow-me-for-home-and-church-old-testament-2026
bun shelf build liahona --issue 2026/11     # also friend, ftsoy; newest issue by default
bun shelf build interpreter-volume --volume 69
bun shelf build pages --url https://www.fairlatterdaysaints.org/blog/2021/...   # sites with an adapter
bun run extension:build                     # build/extension/{firefox,chrome}
bun shelf send fair-ces-rebuttal --to you@kindle.com   # needs RESEND_API_KEY and SHELF_FROM_EMAIL
bun test
bun run check                               # svelte-check
bun run lint
bun run db:generate                         # after changing src/lib/server/db/schema.ts
```

Fetched pages are cached in `.cache/http`, so rebuilding is fast and doesn't hit the source sites
again. Delete that folder to refetch.

To read a personal build without email, upload the EPUB at https://www.amazon.com/sendtokindle.

## Stack

A Manifest V3 browser extension (plain TypeScript, bundled by Bun) talks to `/api` with a personal
token. The server is SvelteKit 3 on Bun, deployed to Railway with Postgres (Drizzle) and magic-link sign-in (better-auth). The book pipeline (`src/lib/server/shelf/`) doesn't
depend on SvelteKit and is shared by the CLI, the web app and the scheduled worker. Email goes
through Resend.

## Deployment

Runs at https://shelf.ebrouwer.dev on Railway (project `shelf`), deployed on every push to `main`:

- **`web` service:** Railpack builds with `bun run build`, the pre-deploy step runs `bun scripts/migrate.ts`, and the start command is `bun build/index.js`. A volume at `/data` holds the page cache (`SHELF_CACHE_DIR=/data/http`) and downloads (`SHELF_BOOKS_DIR=/data/books`).
- **`Postgres` service:** Railway's template; `DATABASE_URL` is a reference variable.
- **Email:** Resend, sending as `shelf@ebrouwer.dev` (the domain was already verified).
- **DNS:** Porkbun has a `shelf` CNAME to Railway plus a `_railway-verify.shelf` TXT record.

Environment variables are listed in `.env.example`. Set `BODY_SIZE_LIMIT=20M` so bundles of captured
pages fit in one request. `ORIGIN` and `BETTER_AUTH_URL` are the public URL. Set
`RAILPACK_DEPLOY_APT_PACKAGES="fontconfig fonts-dejavu-core"`: the generated covers draw their title
with a system font, and the base image has none.

## License

The code is MIT licensed. Content delivered through Shelf belongs to its publishers and is
subject to their terms.
