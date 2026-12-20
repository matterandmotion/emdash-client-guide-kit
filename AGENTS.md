# AGENTS.md

This repository is a **website guide**: a private Starlight site that shows a client's team how
to run their website in the EmDash admin. It's made with
[emdash-client-guide-kit](https://github.com/matterandmotion/emdash-client-guide-kit). You
write it, from the website's own code and a local copy of the website, with the kit's commands.

## First: is this a guide?

Check before changing anything:
- **This is the kit itself** if its git remote is `matterandmotion/emdash-client-guide-kit`
  (`git remote -v`). Don't write a guide here. Changes to the kit follow
  [CONTRIBUTING.md](CONTRIBUTING.md). To write a guide, the developer first creates one from
  the template ([01 Setup](kit/playbook/01-setup.md#the-repo)).
- **This is a guide that isn't set up yet** if `guide.config.json` still says
  `"repo": "../website"` and there's no such folder. Start with
  [01 Setup](kit/playbook/01-setup.md), and ask the developer for what it needs.

## Who reads what

- **The guide's readers** are the client's editors and administrators. They know their website,
  not its code or EmDash. Everything you write is for them.
- **The developer** who built the website runs you. They answer your questions, review the
  guide, and publish it.
- **This file and `kit/playbook/`** are for you. They belong to the kit and are replaced when the
  kit is updated. **`NOTES.md`** belongs to this guide: read it first, and keep the guide's own
  decisions there (terminology, things the developer told you, what was left out and why).

## Rules

1. **Describe the website as it is.** Every statement comes from the sources in
   [04 › Accuracy](kit/playbook/04-writing.md#accuracy), in that order, never from memory or
   guessing. The EmDash docs describe only the latest EmDash; this guide describes the version
   the website runs.
2. **Never touch the live website.** Don't sign in to its admin, don't send its forms, don't use
   its data. Work with the local copy (`npm run site`). Reading its public pages the way any
   visitor does is fine, for example to check the current wording.
3. **The website repo is read-only.** Don't edit it, install in it or run its scripts. The kit
   reads it through git.
4. **Nothing private goes into the guide**, its screenshots or `sample/`:
   - no passwords, tokens or server details
   - no customers' data or personal email addresses

   Only the client's public contact details, when the guide needs them; list them in
   `guide.config.json` → `privacy.allow`. When in doubt, ask the developer.
5. **Don't push the website to change.** The guide never asks for an EmDash upgrade or a change
   to the site. Where the admin can't do something, the guide says so and names who to ask.
6. **Write in English** unless `guide.config.json` says otherwise and the developer asked for it.
7. **Ask the developer** when the code and the admin don't answer a question. Don't invent.

## The work, in order

| Step | Commands | Playbook |
| --- | --- | --- |
| 1. Set up the guide | `npm install`, `npm run kit -- doctor` | [01 Setup](kit/playbook/01-setup.md) |
| 2. Start the local copy, with content | `npm run site`, `npm run sample:export` | [02 Local copy](kit/playbook/02-local-copy.md) |
| 3. Learn the site, plan the guide | `npm run discover`, `npm run kit -- admin-map`, `npm run kit -- roles`, `npm run coverage -- --details` | [03 Plan](kit/playbook/03-plan.md) |
| 3b. **Ask the developer**, all at once: the plan, and every question so far | | [03 › Ask](kit/playbook/03-plan.md#ask-the-developer-all-at-once) |
| 4. Write the articles | | [04 Writing](kit/playbook/04-writing.md) |
| 5. Take the screenshots | `npm run shots` | [05 Screenshots](kit/playbook/05-screenshots.md) |
| 6. Check, and hand over for review | `npm run check` | [06 Check and review](kit/playbook/06-check-and-review.md) |
| Later: the website changed | the same commands again | [07 Refresh](kit/playbook/07-refresh.md) |
| Later: a newer kit (only when the developer asks) | `npm run kit -- update` | [07 › A newer kit](kit/playbook/07-refresh.md#a-newer-kit) |
| Publishing (only when the developer asks) | `npm run access`, `npm run deploy` | [08 Publishing](kit/playbook/08-publishing.md) |

Every command runs as `npm run kit -- <command>`. The common ones also have short forms:
- `npm run site`
- `npm run discover`
- `npm run sample:export` (that's `kit sample export`)
- `npm run shots`
- `npm run coverage`
- `npm run check`

`npm run kit -- help` lists them all; `npm run kit -- help <command>` explains one. None of
them asks questions while running, so they're safe to run without a terminal.

## Done means

- **`npm run check` passes.** That means:
  - every item in `coverage.json` is documented or has a reason
  - every field is in a table or excused
  - every screenshot is taken
  - every link works
  - nothing private shows in the text
- **You looked at every screenshot.** `check` can't see inside images.
- **`guide.config.json` → `documented`** names the EmDash version and website commit the guide
  describes.
- **The developer has read the guide.** Tell them what you weren't sure about.

## Where things are

| Path | Owner | What |
| --- | --- | --- |
| `guide.config.json` | guide | Title, the website repo and live address, contact, privacy allowlist, what's documented |
| `NOTES.md` | guide | This guide's decisions, for you and the next agent |
| `src/content/docs/` | guide | The articles |
| `src/data/site/` | guide (written by `npm run discover`) | The website's model and profile |
| `src/assets/screens/` | guide (written by `npm run shots`) | Screenshots, and which version each came from |
| `shots/` | guide | Screenshot lists |
| `sample/` | guide | Sample content for the local copy (`seed.json`, `media/`, `local-data.mjs`) |
| `coverage.json` | guide | What the guide covers, and why the rest doesn't apply |
| `astro.config.mjs`, `src/styles/` | guide | Sidebar, logo, styles |
| `kit/`, `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `CHANGELOG.md` | kit | Don't edit: a kit update replaces them. `kit/manifest.json` says which kit version this is |
| `.local-site/` | nobody (not committed) | The local copy of the website, the admin maps (`admin-map.json`, one per role) and `roles.json` |
