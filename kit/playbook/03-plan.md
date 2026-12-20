# 03 Learn the site, plan the guide

Goal: you know what every part of the admin does on this website, and you have a list of
articles that covers everything `coverage.json` asks for.

## What the admin has

```bash
npm run discover                # → src/data/site/model.json and profile.json
npm run kit -- admin-map        # → .local-site/admin-map.json: every admin screen's labels
```

- **`model.json`**: every collection, block type and field, with the admin's labels, kinds,
  whether each is required, per language or shared, choices, list rows, and links.
  `<Fields>` tables are built from it. EmDash calls a plain multi-line text field
  (`"type": "text"` in a seed) `richText`: it isn't formatted text. Formatted text is
  `portableText`. `<Fields>` words them "Text" and "Rich text".
- **`profile.json`**:
  - the EmDash version and website commit
  - languages and sign-in
  - plugins and their admin pages
  - the admin areas this site hides
  - taxonomies, menus, widget areas and sections
- **`admin-map.json`**: what each screen of this version's admin shows: headings, buttons,
  tabs, labels. Use it for exact wording, and open the local admin yourself for anything it
  doesn't answer. It isn't committed, because it holds content titles.

## What the website does with it

The admin says what can be changed; the website's code says what each change does. Read the
website repo (only read it):

- **Its README, AGENTS.md or CLAUDE.md**, if it has them, first.
- **The seed file and `astro.config.*`**: the model, languages, EmDash plugins, admin settings
  (hidden areas, upload limits).
- **The pages and components** (`src/pages/`, `src/layouts/`, `src/components/`, or wherever the
  site keeps them). For each page of the website, learn:
  - which fields it shows, where, and in what order
  - **what it shows when a field is empty**: a default, a fallback, or nothing
  - how text is treated: line breaks, markdown or not, capitals added by the design, length limits
  - how images are cropped and sized; whether focal points matter
  - how lists are ordered and filtered
  - what is **fixed in the code**: words, menus, layout, behaviour the admin can't change
  - for each language: what's translated, what's shared, and what visitors see when a
    translation is missing
- **Plugins of the site's own**: what their admin pages do, step by step.
- **Anything time- or cache-related**: when visitors see a change, scheduled tasks.

Write what you learn that the code doesn't make obvious into `NOTES.md`, with the file it came
from. The next agent, or you after a refresh, will need it.

## What each role sees

The local copy signs you in as an Admin, so `admin-map` and every screenshot show the Admin's
view. Most readers have other roles, and EmDash shows them less. Before writing what a role can
do or where it finds something, check it in the installed EmDash:
- the permissions: `.local-site/site/node_modules/@emdash-cms/auth/src/rbac.ts`
- what the admin shows each role: its sources are in the source maps,
  `.local-site/site/node_modules/@emdash-cms/admin/dist/*.js.map` (`sourcesContent`). Look for
  the sidebar's `minRole` and conditions such as `role >= ROLE_EDITOR`.

In EmDash 1.7 and 1.8:
- **The sidebar.** Contributors and Authors see the Dashboard, the Calendar, the collections and
  Media. Editors also see Comments, Menus, Widgets, Sections, Bylines and the taxonomies. Only
  Admins see Redirects, Content Types, Byline Schema, Users, Plugins, Import and Settings.
- **Their own settings** (passkeys, Sidebars, the admin's language): through their name at the
  top right, the account menu: **Security Settings**, **Settings**, **Log out**. Below Admin,
  **Settings** holds only **Security** and **Personal** (Sidebars, Language). Its other sections
  (General, Social Links, SEO, Cache, Media, API Tokens, Email and the rest) show only to
  Admins.
- **The editor.** The Bylines panel is for Editors and up. The Ownership panel shows only to
  Admins. Editors and up change the publication date, once the entry is published.
- **The website's toolbar** and its Edit mode: Authors and up, not Contributors.
- **The Dashboard's Overview** shows Users only to Admins, and Scheduled only while something
  is scheduled.
- **Contributors** save drafts of their own entries, pick existing categories or tags for them,
  and upload files. They can't edit a file's details, publish, or move anything to the trash.
- A screen that isn't in a role's sidebar can still open by its address when the role may read
  it (Editors can view Redirects that way).

Write which role each step is for. Say once, early in the guide, that its screenshots show an
Admin's view: the whole sidebar and, in the editor, the Ownership panel. Say it again in a
screenshot's alt text where the Admin-only part is what the shot is about, such as Settings or
Users. Where a shot is about something other roles use too, leave the Admin-only parts out of
the frame: `selector: 'main'` drops the sidebar, `selector: "[role='dialog']"` crops to a
dialog.

## What the guide must cover

```bash
npm run coverage -- --details
```

This adds to `coverage.json` everything this guide must account for:
- **the kit's checklist items that apply to this site** (`kit/checklist/`), with what each
  article should cover, the EmDash docs page, and the changes between EmDash versions. Write
  for the changes marked "this site has it" and ignore the rest.
- **the site's own parts**:
  - `collection:…`
  - `block:…`
  - `plugin-page:…`
  - `taxonomy:…`
  - `menu:…`
  - `widget-area:…`

Each item ends up either `documented` (with the page that covers it) or `not-applicable` /
`deferred` with a reason. A reason is something a reviewer can check: "Comments are hidden in
this admin (admin.hiddenNavItems)", "The site has no menus: the navigation is fixed in the
code".

An area the site doesn't use can still show in the readers' sidebar (Comments, Widgets or
Sections, for Editors). Mark it not applicable, and also name it in one place the readers will
find, such as a Help article, so an entry nobody explained doesn't puzzle them.

## Plan the articles

Organise the guide around **what the client sees on their website and wants to change**, not
around EmDash's structure. A shape that works:

| Sidebar group | Folder | Holds |
| --- | --- | --- |
| Welcome | `index.mdx` | What the guide is, the site in short, where to start, about the screenshots |
| Getting started | `start/` | Signing in, a tour of the admin, the kinds of field, saving and publishing (drafts, publishing, scheduling, taking things off the site, earlier versions, two people on one entry) |
| Page by page | `pages/` | One article per page (or kind of page) of the website, top to bottom |
| The site's own groups | e.g. `projects/`, `blog/`, `layout/` | Content the client adds often (adding a project, writing a post), and plugin admin pages |
| Languages | `languages/` | Only for multilingual sites |
| Images and files | `media/` | The media library, preparing images and videos |
| Site-wide | `site/` | Menus, settings, SEO, redirects, widgets |
| People | `people/` | Users and roles, self-signup, the admin's language |
| Help | `help/` | What's fixed in the design, troubleshooting, areas for the developers |

Then map every `coverage.json` item to an article and an anchor. One article often covers
several items. Most `collection:…` items are covered by a "Page by page" article, or by a
how-to article such as "Adding a project".

As you create each folder, add its group to the `sidebar` in `astro.config.mjs`. `group()` is
a helper defined at the top of that file; it lists every article in the folder, ordered by each
article's `sidebar.order`:

```js
sidebar: [
  { label: 'Welcome', slug: 'index' },
  group('Getting started', 'start'),
  group('Page by page', 'pages'),
],
```

`src/content/docs/index.mdx` is a placeholder from the template: rewrite it as the guide's
Welcome page ([04](04-writing.md#welcome-indexmdx)).

## Ask the developer, all at once

Before writing most of the guide, stop and send the developer one message with:
- the article plan, and the items you'd mark not applicable, with reasons
- every question the code and the admin didn't answer, numbered: which local database holds
  the content, the contact for changes in the code, who uses the admin and with which role,
  the client's words for things, whether email works on the live site, who looks after backups
  and going live, and anything else you found

The developer may answer later, so write what doesn't depend on the answers first (Getting
started, a first page-by-page article as a sample of the style), commit, and end your turn
with the questions. Record the answers in `NOTES.md`.

## Labels that change with the language picker

On a multilingual site, the admin shows a translated taxonomy's name in the sidebar in the
language chosen in the list's language picker ("Kategorien" or "Categories").
`admin-map` records one of them; name both where it matters.
