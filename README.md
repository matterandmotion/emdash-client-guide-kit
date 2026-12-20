# emdash-client-guide-kit

A kit for writing a website guide for a client's [EmDash](https://emdashcms.com) site: a private
[Starlight](https://starlight.astro.build) site that shows the client's team how to run their
website in the EmDash admin, page by page, with screenshots and field tables taken from the site
itself.

It's made for EmDash developers and their coding agents, whatever the tool or model: `AGENTS.md`
is the entry point. Each guide documents the EmDash version its site runs, and never asks the
site to upgrade.

**Status:** an early version (0.x). See [CHANGELOG.md](CHANGELOG.md) for what each version
does.

- **Checked against EmDash 1.3, 1.6, 1.7 and 1.8,** on sites using SQLite and Cloudflare D1/R2 in dev.
  Newer versions usually work; the guide always describes what the site's own admin shows.
- **Tested on Linux with Node 24.** macOS and Windows aren't tested yet.

## Using it

Needs Node 22.12 or newer, git and tar, and the website's git repo on the same machine. Use
npm 11.21 or newer if the guide's CI runs on GitHub Actions: lockfiles from older npm can fail
there.

1. Create the guide from this template, as a private repo next to the website's:

   ```bash
   gh repo create acme-guide --private --template matterandmotion/emdash-client-guide-kit --clone
   ```

2. Open it with your coding agent and ask it to write the guide for the website. It starts at
   [AGENTS.md](AGENTS.md) and follows [kit/playbook/](kit/playbook/). Along the way it will ask
   you:
   - where the website repo is
   - which of your local databases holds the site's real content
   - what the client calls things
   - who to name for changes in the code
3. Review what it wrote, then publish the guide behind access control. The kit can do that on
   Cloudflare ([kit/playbook/08-publishing.md](kit/playbook/08-publishing.md)).

When the website changes, ask the agent to refresh the guide
([kit/playbook/07-refresh.md](kit/playbook/07-refresh.md)).

## Updating a guide's kit

A guide keeps the kit version it was made with, and keeps working with it. To bring a guide to
a newer kit, when you want its fixes or its knowledge of newer EmDash versions:

```bash
npm run kit -- update            # shows what would change
npm run kit -- update --apply    # does it; then npm test, npm run check, and commit
```

It replaces the kit's own files, adds the template's new files, and adds new npm scripts and
dependencies. The guide's articles, screenshots and settings stay as they are. A file both the
guide and the kit changed is left alone, with the kit's change shown to bring over by hand.

A guide made with 0.2.0 or earlier has no `update` command yet. Run the new kit's once:

```bash
git clone --depth 1 https://github.com/matterandmotion/emdash-client-guide-kit ../kit-new
node ../kit-new/kit/bin/kit.mjs update --guide . --from ../kit-new           # then --apply
```

## An example

[emdash-client-guide-example](https://github.com/matterandmotion/emdash-client-guide-example) is
a complete guide made with the kit: 44 articles with field tables and 59 screenshots, for
EmDash's marketing starter on EmDash 1.7. Its website is
[emdash-client-guide-example-site](https://github.com/matterandmotion/emdash-client-guide-example-site).

**Read it live:** https://emdash-guide-example.matterandmotion.studio (public, because it's an
example; a client's guide stays behind access control).

### Tested with

Each run followed `AGENTS.md` from a developer's brief, and Claude reviewed and finished the
result. Each agent's report on the kit led to fixes in the next version.

| Agent | Kit | What it did | What the kit changed after it |
| --- | --- | --- | --- |
| opencode with GLM 5.4 | 0.1.0 to 0.2.0 | Wrote the example for EmDash 1.6: 43 articles, 57 screenshots | 0.2.0 and 0.3.0: screenshots in the site's time zone, cleaner crops, a check for missing imports, more screenshot options |
| opencode with GLM 5.3 Flash | 0.4.0 | Refreshed it for EmDash 1.7 in one run: a new article on comments, 10 articles updated, every screenshot retaken | 0.4.1: clearer notes on comments, a retry when the local copy doesn't start, screenshot errors that name the failing step |
| Antigravity CLI with Gemini 4 Neon High | 0.4.1 | Wrote a guide for EmDash's blog starter on EmDash 1.7.1: 22 articles, 32 screenshots | 0.5.0: what each role sees, the local copy in UTC, a retry for slow first website shots, `admin-map` for every collection |
| Claude Code with Claude Sonnet 5.5 | 0.4.1 | Wrote a guide for EmDash's portfolio starter on EmDash 1.7.1 in about 30 minutes: 35 articles, 64 screenshots | 0.5.0: what each role sees, a check for colons in frontmatter, more screenshot notes |
| Claude Code with Claude Sonnet 5.5 | 0.4.0 to 0.6.0 | Refreshed the example for EmDash 1.8 in about 16 minutes: the kit updated, the menus article rewritten for the new editor, role statements corrected, 63 screenshots | 0.6.1: a clear stop when the guide's packages aren't installed, `maxh` for every shot, more notes on roles and menus |

## What the kit does

- **A local copy of the website** (`npm run site`): built from the website repo at one commit,
  with a fresh database and, optionally, sample content from a copy of the developer's local
  database (`npm run sample:export`). It runs on localhost without Cloudflare credentials and
  never touches the website repo, the developer's database or the live site.
- **The admin, read from the copy:**
  - `npm run discover`: every collection and field with the admin's own labels, the EmDash
    version, languages, plugins, hidden areas
  - `npm run kit -- admin-map`: every screen's buttons and headings
  - `npm run kit -- roles`: the admin as an Editor, an Author and a Contributor see it, and
    what each doesn't have that the Admin does, from sample users the kit makes in the copy
- **What the guide must cover** (`npm run coverage`): the kit's EmDash checklist, verified
  against running admins and filtered to what applies to the site and its version, plus the
  site's own collections and plugin pages.
- **Field tables and screenshots that can be regenerated:**
  - `<Fields>` tables built from the model
  - read-only screenshots from shot lists (`npm run shots`), shown with `<Screen>`, as the
    Admin or as the role an article is for
- **A gate** (`npm run check`): the guide doesn't pass while anything is uncovered, a field or
  screenshot is missing, a link is broken, or something private shows.
- **Private publishing, if you want it** (`npm run access`, `npm run deploy`): the guide on a
  Cloudflare Worker with Cloudflare Access in front, readers invited by email, and a check
  after each deploy that no address shows the guide without sign-in. It can also deploy from
  GitHub Actions on every push. Any other static host works too.

How an agent uses all this is in [AGENTS.md](AGENTS.md) and [kit/playbook/](kit/playbook/).
`kit/` belongs to the kit; everything else belongs to a guide made from it
([kit/README.md](kit/README.md)). Changing the kit itself: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
