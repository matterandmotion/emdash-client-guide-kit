# Contributing to the kit

This file is for changes to the kit itself. Writing a guide with the kit starts at
[AGENTS.md](AGENTS.md).

## How the repo is laid out

The repo is both the kit and the template every guide starts from. `kit/manifest.json` says who
owns each file, and `npm run kit -- update` follows it:
- **`kitFiles`** (`kit/`, `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `CHANGELOG.md`) belong to
  the kit. An update replaces them.
- **`templateFiles`** (`astro.config.mjs`, `wrangler.jsonc`, `.gitignore`…) are starting points
  that belong to the guide. An update adds the missing ones and updates those a guide never
  changed; it shows the kit's change for the rest.
- **`guideFiles`** (`guide.config.json`, `NOTES.md`, `README.md`…) and everything else are the
  guide's. An update never touches them. `package.json` is merged: new scripts and dependencies
  are added.

A new file outside `kit/` must be added to one of the lists; a test checks.

See [kit/README.md](kit/README.md) for what's in `kit/`.

## Rules for the kit's code

- **Node only.** Runtime dependencies are what a guide already needs: Astro, Starlight, sharp,
  Playwright. Use Node's built-ins (`node:test`, `parseArgs`, `fetch`) before adding a package.
- **The website repo is read through git only** (`git show`, `git archive`). Its working tree,
  databases and uploads are never written. The developer's local database is read only after
  copying it.
- **Only localhost.** Anything that talks to a running site goes through `assertLocal`. Screenshot
  and crawl contexts block admin writes and the site's public domains.
- **No Cloudflare credentials** reach the local copy (`safeEnv`). Only `access` and `deploy`
  use them, for the guide's own Worker and Access app, and never print the token.
- **Commands explain themselves:** a `summary` and a `usage` (`npm run kit -- help <command>`),
  and errors as `KitError` with what to do next.
- **Plain words** in messages and docs: they're read by agents and developers, and passed on to
  clients.

## Working on it

```bash
npm install
npm test          # node:test, kit/test/*.test.mjs
npm run build     # the template builds as a guide
```

Changes to commands that touch a website must be tried on real sites. Make a test guide outside
the repo for each test site:
1. Copy the repo there, without `.git` and `node_modules`.
2. Link `node_modules` from the repo.
3. Point `guide.config.json` → `site.repo` at the site.
4. Run the commands.

The kit was built against two client sites, one on EmDash 1.3 (SQLite in dev) and one on 1.6
(Cloudflare D1 and R2 in dev). Cover both kinds of runtime when the change could differ between
them. Never commit anything from a client site: not screenshots, not samples, not discovered
data.

Changes to `access` or `deploy` must be tried on a Cloudflare account kept for testing, never
on one that hosts real guides or sites. Use a test copy of the template, with its own Worker
name, and two email addresses you control: one on the list and one not. Check in private
windows that the first gets in and the second gets no code. Delete the Worker, the Access app,
its policy and the test users' seats afterwards.

Changes to `AGENTS.md` or the playbook are best tried the way they're used: give a fresh agent,
with no other context, a new guide made from the template and nothing but a developer's brief.
Answer its questions as the developer would, then read its guide and its report on the kit.
Use a public site (an EmDash starter) for agents from other providers.

## Keeping up with EmDash

EmDash ships a minor version about every two weeks. Guides keep describing whatever version
their site runs; the kit's job is to know what changed. For each release:

1. **Read the release notes** of `emdash` and `@emdash-cms/admin`
   (github.com/emdash-cms/emdash/releases). Note every change an editor or a site administrator
   would see: screens, buttons, labels, dialogs, behaviour, roles, settings.
2. **Run the new version:**
   - bring up a local copy of a site on it (`npm run site` in a test guide whose site was
     upgraded in a scratch copy)
   - run `npm run kit -- admin-map`
   - compare `.local-site/admin-map.json` with the previous version's
3. **Update `kit/checklist/emdash-admin.json`:**
   - add a `changes` entry (newest first) to every item the release affects, in the admin's
     own words
   - add `since` to new items and `until` to removed ones
   - add items for new parts of the admin
   - add the version to `verifiedAgainst`
4. **Check the commands still work:** `npm run site`, `discover`, `shots`, `admin-map` and `check`
   on the new version. The admin's markup can change, and so can manifest keys, API shapes and
   the seed format. Keep older versions working: guides don't upgrade.
5. **Update the playbook** where it names admin labels or behaviour.
6. Open a PR.

## Branches and releases

- Work on a feature branch and open a pull request into `staging`. GitHub Actions runs the
  tests and the build on every pull request.
- Releases are a pull request from `staging` into `main`, merged with a merge commit, then a
  tag (`v0.1.0`) and a GitHub release with the version's `CHANGELOG.md` section.
- Before a release, bump `version` in `kit/manifest.json` and add the version to
  `CHANGELOG.md`.
- When a version asks more of a guide than new files (a new setting, a renamed component,
  screenshots to retake), say so in its `CHANGELOG.md` section, under **Updating a guide**.
  `kit update` shows those sections.
- `main` is what "Use this template" copies.
