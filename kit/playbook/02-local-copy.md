# 02 The local copy, with content

Goal: the website running on this machine with content the client will recognise, and nothing
private in it.

## Before the first start: what could reach the outside

The local copy runs the website's own code, so look at the site before starting it:
- **Remote bindings.** Read the site's Cloudflare config: `wrangler.jsonc` / `wrangler.toml`,
  or `cloudflare.config.ts` (EmDash's Cloudflare starters from 1.8). A binding marked
  `remote: true` would use the real Cloudflare resource; the kit prints a note when it sees
  one.
- **Services the site calls from its server code:** email, form handlers that forward to a CRM
  or a form service, webhooks, payment and analytics APIs. Search its `src/` for `fetch(`, API
  keys and service names.
- **Keys committed to the repo:** `.env` or `.dev.vars` files. The kit prints a note when the
  repo commits one.

If you find any of these, tell the developer before going on. Never trigger them: don't send
the site's forms, and don't run anything that would call such a service.

What the kit does for you:
- runs the copy on localhost, in dev mode
- runs it without Cloudflare credentials or Wrangler's saved login
- strips EmDash, database and Cloudflare settings from the environment
- gives it a database of its own, made fresh from the seed

What the kit can't do is stop the site's own server code from calling a service with a key that
is committed to the repo. That's why you look first.

## Start it

```bash
npm run site            # start (or check) the local copy
npm run site -- status  # what it holds
npm run site -- stop
npm run site -- reset   # throw its database away and seed it again
```

The first start takes a few minutes:
1. It unpacks the website at `site.ref` into `.local-site/site`.
2. It installs the website's dependencies.
3. It writes the local seed, starts the dev server and signs in.

Later starts reuse everything that hasn't changed.

**To look at the admin yourself,** open
`http://localhost:<site.port>/_emdash/api/setup/dev-bypass?redirect=/_emdash/admin` in a
browser. That's EmDash's development sign-in, and it only works on the local copy. Anything you
change there changes only the local copy, and `npm run site -- reset` undoes it.

## Content: three ways, in this order

Screenshots need content, and the client should recognise their own site in them.

1. **The website's seed has content.** Check after the first start: open the admin and look
   at the lists. If the pages look like the real site, you're done. Most starter seeds have
   little or no content. When the developer says the seed is the content (a site that isn't
   live yet, say), skip `sample:export`, and add what the screenshots need in
   `sample/local-data.mjs` ([below](#data-a-seed-cant-hold-and-drafts)).
2. **The developer's local database has it.** This is the usual case.

   ```bash
   npm run sample:export                      # only lists the local databases; changes nothing
   ```

   Ask the developer:
   - **which database** holds the site's content
   - **whether it holds data copied from the live site:** users, form submissions, orders.
     If it does, decide together which collections to leave out.

   Then:

   ```bash
   npm run sample:export -- --database <file> [--skip <collections>]
   npm run site                               # rebuilds the local copy with the sample
   ```

   - The database is copied first, and only the copy is read.
   - Only published entries are kept.
   - Collections whose names say they hold people's data (submissions, orders, messages,
     bookings…) are left out unless you `--include` them after checking.
   - Images are made at most 1600 px and their metadata is removed.
   - When `sample/media/` is large (it prints the size), `--limit <n>` keeps fewer entries per
     collection, plus every entry they link to.
3. **There is no content anywhere.** Write `sample/seed.json` yourself, in EmDash's seed format,
   holding only content (`content`, taxonomy terms, menus, settings); the model always comes from
   the website's seed. Use realistic text; the website's public pages are a good source. The
   guide's "About the screenshots" note then says the content is sample content.

### Review the sample before committing it

`sample:export` ends with strings that look like email addresses or phone numbers. Go through
them:
- **The client's public contact details** (already on the website): fine to keep.
- **Anything else personal:** replace it with made-up details (`Jane Example`,
  `jane@example.com`) or remove the entry.

The list only catches emails and phone numbers. `sample:export` also lists entries that look like
tests or examples, and any redirects: keep only what the guide needs. **Read `sample/seed.json`
yourself** for names, addresses, messages, unpublished announcements, internal notes and test
entries. Tell the developer what you changed.

`sample/` holds the client's content and pictures, and is committed with the guide. If the
guide's repo is public, ask the developer first; they may prefer to keep `sample/` out of git
(add it to `.gitignore`).

### IDs stored in content

Some sites store entries' or terms' IDs as plain values: a custom admin page that saves a list of
projects, for example. Seeding gives every entry and term a new ID. `sample:export` handles it:
- **Entry IDs** are rewritten so EmDash maps them to the new entries.
- **Term IDs** can't be mapped that way. They're listed in `sample/ids.json`, with the term each
  named. Look each one up in `sample/local-data.mjs` by taxonomy, slug and locale, and write the
  new ID.
- **Taxonomy terms' translation links**, which `export-seed` leaves out, are restored.
- **Images inside blocks, rich text and galleries**, which `export-seed` leaves pointing at the
  developer's media library, go into `sample/media/` with the rest.

If the content still names things that no longer exist (an arrangement saved by a custom admin
page, say), recreate it in `sample/local-data.mjs` and say in `NOTES.md` that it's made up.

### Match the live site's state

A fresh local copy is "live" in **Settings › General › Site Status** (on sites that have it).
If the live site is still in staging, set the copy the same way in `sample/local-data.mjs`
(see the template), so the screenshots show the Staging badge and **Go live**.

### When seeding fails

`npm run site` shows EmDash's own reason, for example
`Field 'category' is required and must reference at least one entry` or
`faq_items: must contain at least 3 blocks`. That usually means the exported content is older
than the website's current rules. Fix the entry it names in `sample/seed.json`: fill in what's
missing, or remove the entry and whatever links to it. Then run `npm run site` again.

## Data a seed can't hold, and drafts

`sample/local-data.mjs` adds what a seed can't hold. It runs once after each fresh seeding,
against the local copy only, so after changing it, run `npm run site -- reset`. It's the place
for:
- **a draft change** on an entry, for screenshots of drafts
- **comments** from visitors, and editorial comments on entries (EmDash 1.7 and later; the
  template shows how)
- **bylines**, and who owns an entry, so the Ownership panel and the author filter show a name
- **plugin data**

Start from `kit/templates/local-data.mjs`. People in it are always made up. Never add data by
sending the site's forms unless you've checked that the form handler only writes to the
site's own database (see above).

## Dates

Seeded entries carry the date the local copy was seeded, not the live site's dates. Mention it
in the guide's "About the screenshots" note when dates show in screenshots.

The local copy runs in UTC, as hosted servers do, so the dates the website prints come out as
they do live, and not in your own time zone. The admin shows times in the website's time zone
in screenshots.
