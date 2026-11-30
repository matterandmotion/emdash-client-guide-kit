# Changelog

What each version of the kit does, for developers deciding whether to bring a guide's `kit/`
folder up to date. A guide never has to update: it keeps working with the kit it was made with.

## 0.1.0

The first version. A coding agent, of any tool or model, writes a private website guide for a
client's EmDash site, following `AGENTS.md` and `kit/playbook/`.

**The local copy of the website** (`npm run site`)
- Built from the website repo at one commit with `git archive`. The repo, the developer's own
  database and the live site are never touched.
- Runs in dev mode on localhost, without Cloudflare credentials, with a fresh database seeded
  from the website's seed file.
- Sample content from a copy of the developer's local database (`npm run sample:export`):
  - published entries only
  - collections that look like people's data are left out
  - images made smaller, with their metadata removed
  - translation links and stored IDs restored
  - a review list of anything that looks personal or like a test

**Reading the admin**
- `npm run discover`: every collection, block type and field, with the admin's own labels,
  and the site's languages, plugins, hidden areas, taxonomies and menus. Lists what changed
  since the last run.
- `npm run kit -- admin-map`: every admin screen's headings, buttons and labels.

**The guide**
- `<Fields>` tables built from the model: an unknown field stops the build.
- `npm run shots`, read-only, with requests to the live site blocked:
  - screenshots of admin screens, runs of fields, list rows, editor panels and public pages
  - signed in or not
- `<Screen>` shows a screenshot, or a placeholder until it's taken.
- `npm run coverage`: what the guide must cover. That's the items of the EmDash checklist that
  apply to the site (checked against running 1.3.0 and 1.6.0 admins, with version notes), plus
  the site's own collections, block types and plugin pages.
- `npm run check`: fails on anything uncovered, a field missing from the tables, a screenshot
  still to take, a broken link, or something private on a page.

**Publishing** is up to the developer. `kit/playbook/08-publishing.md` recommends Cloudflare
Workers with Cloudflare Access in front, and notes that Zero Trust's Free plan still asks for a
payment method.

**Not yet**
- commands to deploy a guide behind Cloudflare Access
- a command to update a guide's `kit/` folder
