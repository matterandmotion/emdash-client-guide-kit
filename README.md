# emdash-client-guide-kit

A kit for writing a website guide for a client's [EmDash](https://emdashcms.com) site: a private
[Starlight](https://starlight.astro.build) site that shows the client's team how to run their
website in the EmDash admin, page by page, with screenshots and field tables taken from the site
itself.

It's made for EmDash developers and their coding agents, whatever the tool or model: `AGENTS.md`
is the entry point. Each guide documents the EmDash version its site runs, and never asks the
site to upgrade.

**Status:** in development. Not ready to use yet.

## Working on the kit

Needs Node 22.12 or newer (`.node-version` says 24), git and tar.

```bash
npm install
npm test                  # the kit's own tests
npm run build             # the guide builds
npm run kit -- help       # the kit's commands
npm run kit -- doctor     # checks guide.config.json and the website repo it names
npm run site              # starts the local copy of the website (stop | status | reset)
npm run discover          # reads its admin into src/data/site/ and lists what changed
npm run sample:export     # sample content from a copy of the developer's local database
npm run shots             # screenshots listed in shots/*.mjs, from the local copy
npm run coverage          # adds what the guide must cover to coverage.json
npm run check             # builds the guide and checks it (exits 1 when it isn't ready)
```

The local copy of the website (`npm run site`) is what the guide's screenshots and field
tables come from. It's built from the website repo at one commit, in `.local-site/`, with
a fresh database seeded from the website's seed file. The guide's `sample/seed.json` can
supply the content. `npm run sample:export` makes it from a **copy** of the developer's
local dev database: published entries only, media files made smaller, and a list of
anything that looks personal to review. The copy runs in dev mode on localhost without Cloudflare credentials.
It never touches the website repo, the developer's own database or the live site.

`npm run discover` reads the copy's admin into `src/data/site/model.json` (every
collection, block type and field, as the admin labels them) and `profile.json` (EmDash
version, languages, plugins and their admin pages, hidden admin areas, taxonomies, menus).
Articles show fields with `<Fields>`, which takes its labels from that model. A field the
model doesn't have stops the build:

```mdx
import Fields from '@kit/components/Fields.astro';

<Fields collection="projects" />
<Fields collection="projects" rows="gallery" />
<Fields block="faq_item" />
```

`npm run shots` takes the screenshots listed in the guide's `shots/<group>.mjs` from the
local copy. It covers admin screens, runs of fields, editor panels and public pages, all
read-only: admin writes and requests to the live site's domains are blocked. Each screenshot
records the EmDash version and website commit it came from. Articles show them with
`<Screen>`, which shows a placeholder for one not taken yet:

```mdx
import Screen from '@kit/components/Screen.astro';

<Screen name="home/page" alt="The top of the home page" />
```

`npm run coverage` (with `--details`: what each item should cover, and what changed in
which EmDash version) works out what the guide must account for. That's the items of the
kit's EmDash checklist (`kit/checklist/`) that apply to this site, and the site's own
collections, block types, plugin admin pages, taxonomies, menus and widget areas. Each goes
into `coverage.json` as documented (on which page), not applicable (why), or still to do.
`npm run check` builds the guide and fails while anything is missing. It checks coverage,
fields missing from the tables, screenshots still to take, broken links and anchors, and
anything private on a page (email addresses outside an allowlist, tokens, local addresses).
It warns about screenshots taken from another EmDash version.

`kit/` belongs to the kit; everything else belongs to a guide made from it. See
[kit/README.md](kit/README.md).

## License

[MIT](LICENSE)
