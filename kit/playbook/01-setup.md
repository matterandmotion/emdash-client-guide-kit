# 01 Setup

Goal: a guide repo that knows where the website is, with the tools installed and checked.

## The repo

The developer creates the guide from the kit's template, usually as a **private** repo next to
the website's:

```bash
gh repo create <client>-guide --private --template matterandmotion/emdash-client-guide-kit --clone
```

Private is the kit's recommendation: the guide describes how the client's site works, and its
`sample/` folder holds the client's content. A public guide is the developer's call; then ask
them whether `sample/` should stay out of git. Either way, the guide is published behind access control
unless the developer decides otherwise ([08 Publishing](08-publishing.md)).

## Make it this guide's

1. **`guide.config.json`**:
   - `title`: "<Client>: Website Guide", or what the developer prefers
   - `description`: one sentence
   - `site.repo`: the path to the website's git checkout, relative to this file, e.g.
     `"../acme-website"`
   - `site.url`: the live website's address, e.g. `"https://www.acme.example"`. The guide names
     it, and screenshots never load anything from it.
   - `site.ref`: the branch or commit to document; `HEAD` is whatever is checked out. Ask
     which one is live.
   - `site.port`: any free port for the local copy (default 4340)
   - `contact`: who the client asks for changes in the code: an email address or a short phrase
   - `privacy.allow`: email addresses the guide may show, e.g. `["info@acme.example"]` (the
     client's public contact address). Leave it empty until an article needs one.
   - leave `documented` empty until the guide is done
   - `language` is `en` unless the developer asks for another
2. **`README.md`**: replace the kit's README with `kit/templates/README.guide.md`, filled in.
3. **`NOTES.md`**: fill in what you know. Ask the developer:
   - What does the client call things? (their words for pages, sections, products)
   - Who will use the admin, and with which role?
   - Anything about the site the code doesn't show? (what's live, what's coming, what's off)
   - Which parts of the admin should the client not touch?
4. **`package.json`**: set `name` to the guide's name.
5. **Logo**: if the developer gives one, put it in `src/assets/` and set `logo` in
   `astro.config.mjs` (Starlight's `logo` option; light and dark versions if there are two).

## Install and check

```bash
npm install
npx playwright install chromium   # the browser for screenshots, once per machine
npm run kit -- doctor
```

`doctor` checks Node, git and tar, reads `guide.config.json`, and looks at the website repo:
- the commit to document
- the EmDash version it asks for
- its package manager
- where its seed file is

Fix whatever it reports before going on. If Playwright's browser can't be installed, set
`KIT_CHROME` to a Chrome or Chromium executable.

## Commit

Commit the setup (`guide.config.json`, `README.md`, `NOTES.md`). `.local-site/` is never
committed; `.gitignore` already says so.
