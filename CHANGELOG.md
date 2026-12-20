# Changelog

What each version of the kit does, for developers deciding whether to bring a guide's `kit/`
folder up to date (`npm run kit -- update`). A guide never has to update: it keeps working with
the kit it was made with.

## 0.7.0

**See the admin as each role.** The kit signed in to the local copy only as an Admin, so
`admin-map` and every screenshot showed the Admin's view. Most readers are Editors or Authors,
and every agent that wrote or refreshed an example got some role statements wrong, working
them out from the admin's source. Now the kit looks:
- **`npm run kit -- roles`** maps the admin as the Admin and as an Editor, an Author and a
  Contributor (`--role` to choose), and lists what each role doesn't have: sidebar entries,
  Settings rows, screens that say Access denied, show an error, don't load or open read-only,
  and what's missing on a screen, such as an editor panel or a Dashboard count. It writes `.local-site/roles.json`.
- **`npm run kit -- admin-map --as editor`** maps one role, into
  `.local-site/admin-map.editor.json`.
- **`as: 'editor'`** on a shot takes it as that role: admin shots, and website shots with
  EmDash's toolbar.

To sign in as a role, the kit makes a sample user for it in the local copy with EmDash's own
flows: the kit's Admin invites it, and it accepts with a passkey from a virtual authenticator
in the kit's browser. Later sign-ins reuse the browser's session, or that passkey. The invite
email never leaves the machine: under `astro dev` EmDash keeps emails in memory, and the kit
checks first that its development email provider is the one in use, and stops if the local
copy would send email for real. The users are named "Sample Editor" and so on, at
`<role>@example.com`; `guide.config.json` → `sampleUsers` names them. They live in the local
copy's database only. Tried on EmDash 1.7.1 (Node), 1.6.0 and 1.8.0 (Cloudflare); the routes it uses
are in every version the kit supports, from 1.3.

**Entries of their own.** Authors and Contributors can edit only their own entries; any other
entry, and every entry from a seed, opens read-only for them. `sampleUsers.<role>.owns` lists
entries the sample user owns (`"author": { "name": "Sam Lee", "owns": ["posts/my-first-post"] }`):
the kit makes it their owner whenever it signs in as them, as the editor's Ownership panel does,
which leaves a published entry as it is. `roles` maps those entries too, and says so when a
role's entries open read-only.

**Playbooks**
- 03, What each role sees: run `roles` for the readers' roles before writing. The hand-kept
  list of what each role sees is gone; what's left is what a map can't show, what a role may
  do once a screen is open, and how to check it in the installed EmDash.
- 05, Whose view: take each shot as the readers of its article see the admin, `as: 'editor'`
  for articles about editing content, the Admin's view for articles for Admins.
- 04 and 07 point to `roles`; AGENTS.md lists it in step 3.

**Smaller**
- `admin-map` also records each screen's other short texts (a notice, a Dashboard count's
  name), where the screen ended up, and whether it said Access denied. It visits the Dashboard
  once, not again through the logo's link.

## 0.6.1

From the public example's refresh to EmDash 1.8 by Claude Sonnet 5.5 in Claude Code, and its
review.

**The guide's own packages.** A guide cloned on another computer has no `node_modules` until
`npm install`. The local copy lives inside the guide and its dev server reads the guide's
`tsconfig.json`, so it stopped with "Tsconfig not found astro/tsconfigs/strict", which led the
agent to the wrong cause. Now:
- `npm run site` stops at once and says to run `npm install`
- `npm run kit -- doctor` reports whether the guide's packages are installed
- `npm run kit -- update --apply` installs them when they're missing (`npm ci`, which leaves
  `package-lock.json` as it is), not only when `package.json` changed

**Screenshots:** `maxh` now cuts every kind of shot, also an admin part taken with only a
`selector` and the website's pages. Before, it applied only to panels, rows, fields and `grow`
parts. The help says that such an admin part is captured without `pad`.

**Playbooks**
- 03, What each role sees:
  - below Admin, **Settings** holds only Security and Personal
  - how to show roles in screenshots: say once that they show an Admin's view, say it in the
    alt text where the Admin-only part is the subject, and otherwise leave it out of the frame
    (`selector: 'main'`, or the dialog)
- 05: the selector for the Add items dialog's source picker.
- 07:
  - run `doctor` first when the local copy won't start
  - `npm run shots -- --list` lists the screenshot lists
  - `update --apply` installs the guide's packages

**Checklist**
- Menus, 1.8.0:
  - **Listing pages** links to `/<collection>/` whether or not the site has that page
  - dragging an item sideways, or the left and right arrow keys, nests it
  - the add button reads **Add # items**
  - a menu card's **⋯** menu holds **Edit** and **Delete**
- The menus cover says where to find what the site does with each kind of item.
- Plugins, 1.7.0: the Plugins entry shows only to Admins; Editors reach the page by its address.

**Updating a guide:** nothing to redo. A guide whose role notes or captions came from 0.6.0 or
earlier may want the role check in 03 again.

## 0.6.0

Checked against EmDash 1.8.0: on the public example's website upgraded to 1.8.0 (`site`,
`discover`, `admin-map`, `coverage`, all 59 of its screenshots, `check`), and on a fresh copy of
EmDash's Cloudflare portfolio starter (`site`, `sample:export`, `discover`, `admin-map`).

**Seeds with local images work on EmDash 1.8.** From 1.8.0, applying a seed checks each entry
against its fields. The kit takes local image files out of the seed and uploads them once the
site is set up, and the field was empty until then: a required image, such as a gallery row's,
made EmDash reject the whole seed. The field now holds a stand-in that the upload replaces.

**EmDash 1.8's Cloudflare starters** use `cloudflare.config.ts` (the Cloudflare CLI's config)
instead of `wrangler.jsonc`, and keep their local data in `.cloudflare/state`. The kit reads both:
- screenshots block the live site's addresses found there too: custom domains, routes and
  `EMDASH_SITE_URL`
- the local copy's note about remote bindings looks there as well
- `sample:export` lists the databases in `.cloudflare/state`, and fetches R2 media from it

**Checklist** (`kit/checklist/emdash-admin.json`), notes for 1.8.0:
- Menus: the new menu editor. **Add items** picks from each collection and taxonomy, listing
  pages, custom links and headings; each item has a **⋯** menu, and items can be dragged.
  Menus' cover now names categories, listing pages and headings.
- Settings › Cache, for Admins, among the developers' areas.
- A dark mode variant for images in rich text and in a list's rows. The field kinds item covers
  dark mode variants.
- The 404 Errors tab's notice when a site turns 404 logging off.

**Field tables** say when a field can have a dark mode variant (an image field, an image in a
list's rows, the images in a rich text field), and `discover` reports when that changes.

**Playbooks:** 02 names `cloudflare.config.ts`; 03's role map holds for 1.8 (checked against its
admin); 05 has selectors for the new menu editor.

**EmDash's fixes:** the three EmDash bugs the kit works around are fixed. `$media.file` on
Cloudflare and images inside rich text in `export-seed` were fixed in 1.7.1, and the links
between translated terms in `export-seed` in 1.8.0. The kit keeps its workarounds for sites on
older versions; its comments say which version fixed each.

**Updating a guide**
- When the website moves to EmDash 1.8, rewrite the menu article and retake its screenshots: the
  editor is new. [07 Refresh](kit/playbook/07-refresh.md) covers the rest.
- Run `npm run discover`: field tables now mention dark mode variants.

## 0.5.0

Fixes from two new example guides on EmDash 1.7.1: EmDash's blog starter, written by Gemini 4
Neon High in Google's Antigravity CLI, and its portfolio starter, written by Claude Sonnet 5.5
in Claude Code. Reviews of both found most of their mistakes in what each role can see: the
local copy signs in as an Admin, and the agents described the Admin's admin.

**What each role sees** (`kit/playbook/03-plan.md`): a new section with EmDash 1.7's sidebar
for each role, where people who aren't Admins find their own settings (the account menu), the
editor panels and toolbar that depend on the role, and where to check this in the installed
EmDash (`rbac.ts`, and the admin's sources in its source maps). Playbook 05 asks captions to
say when a shot shows something only Admins see.

**The local copy runs in UTC**, as hosted servers do. Dates the website's pages print came out
in the developer's own time zone, so website screenshots of a blog gave it away. The admin's
times in screenshots were already in the website's time zone.

**Screenshots** (`npm run shots`):
- A website shot whose page keeps the dev server busy for more than a minute loads it again.
  On a first start, EmDash 1.7's toolbar icons kept the first signed-in shot past its 2-minute
  limit; once compiled, the page loads in seconds.
- `kit/playbook/05-screenshots.md`: role selectors for tabs and icon buttons, since a `text=`
  click can miss and the shot is still taken; menus that open upward from a crop; collapsed
  panels; EmDash's autosave after typing, which shots block ("Failed to fetch"); hover lost
  when the window is resized; `pad` and `main` in admin crops; a panel's top border; the
  website's fixed header.

**`admin-map`** maps each collection's list and one of its entries (before, only the first
collection's), and records the bar above every screen and the account menu. It no longer
records EmDash's welcome dialog in place of a screen: the dismissal now finishes before the
command blocks requests that change things.

**Check** names an article whose frontmatter has an unquoted value with a colon in it
(`description: The hero: headline and buttons`), with the line and the fix, before building.
The build's own error named neither.

**Playbook and templates**
- 02: a short path when the seed is the content; `sample/local-data.mjs` runs once per fresh
  database, so a change to it needs `npm run site -- reset`.
- 03: `richText` in `model.json` is EmDash's name for a plain multi-line text field; and admin
  areas a site doesn't use but readers still see get a mention in one place.
- `kit/templates/local-data.mjs`: an owner for seeded entries, a byline credited on an entry,
  and comments from visitors.
- The checklist's 1.7.0 Dashboard note: Scheduled shows only while something is scheduled, and
  Users only to Admins.

**Updating a guide**
- Retake website screenshots that show dates: they now come out in UTC.
- Check what the guide says each role can do against 03's new section.

## 0.4.1

Fixes from the example guide's refresh to EmDash 1.7, written by GLM 5.3 Flash in opencode.

**Comments for colleagues** (`kit/checklist/emdash-admin.json`): the checklist now says plainly
that comments on selected text, images and blocks work only in the entry's own rich text fields.
In a rich text field inside a block of a blocks field, such as a Text block's Body, only the
whole entry and its fields take comments. The agent read the old wording as the opposite.

**The local copy** (`npm run site`): when `astro dev` exits before it's ready, which can happen
right after a reset stops the old server, the kit tries once more a few seconds later. If it
fails again, the message ends with the last lines of the dev server's log, where the cause is
(before, only astro's "exited before becoming ready").

**Screenshots** (`npm run shots`):
- A failed action names its step, for example `action 3 of 4, ["click","text=Enter"]`, and says
  what to check. Actions and `selector` crops give up after 10 seconds, not 30.
- `kit/playbook/05-screenshots.md`: things that load the first time they're opened can need 3 to
  4 seconds; a block's menu opens from its **⋯** button (`[aria-label='Hero actions']`); move a
  list's highlight to the item the article names; try new clicks in a throwaway
  `shots/probe.mjs`; and in EmDash 1.7, click the editor's title (`['click', 'h1']`) so focus
  left in a field doesn't show its comment button.

## 0.4.0

Checked against EmDash 1.7.0, and sample content keeps the images inside blocks, rich text and
galleries.

**EmDash 1.7.0** (`kit/checklist/emdash-admin.json`):
- A new item, **Comments for colleagues** (`editorial-comments`, from 1.7.0): editorial comments
  on an entry, a field, a block or selected text; Show comments in the editor bar; replies,
  mentions and resolving, and who may; the badges in the website's Edit mode. Comments on text
  and blocks work only in rich text fields, not inside the blocks of a blocks field.
- 1.7.0 notes on the Dashboard (one Overview card), the editor (Show comments, a comment button
  on each field, Cmd/Ctrl+S), the Short and Long Text placeholders, Edit mode, the colours of
  co-editors and of Revisions, the menu picker's language, Editors and plugins, the new
  permissions, and the Content Types field dialog.
- Tried on the public example site upgraded to 1.7.0: `site`, `discover`, `admin-map`, `shots`,
  `sample:export` and `check` work unchanged.
- The local-data template shows how to add editorial comments for screenshots.

**Sample content** (`npm run sample:export`) brings along the images inside blocks, rich text
and galleries. `emdash export-seed` turns images into files only in top-level image fields: the
others kept pointing at the developer's media library, so the local copy showed them missing,
and nothing said so. They now go into `sample/media/` with the rest, and images that name
nothing in the database are reported. Tried on EmDash 1.7.0 and 1.6.0.

**The local copy** says why it starts again: "Unpacking the website again for a fresh database
(the seed changed)" instead of "Unpacking the seed changed: a fresh database". `help site` says
that a new website commit also starts a fresh database.

**Updating a guide**
- If `sample/seed.json` came from `sample:export` and the website has images in blocks, rich
  text or galleries, run `npm run sample:export` again with the same `--database`, then
  `npm run site`: those images were missing from the local copy, and from screenshots of it.
- Once the website runs EmDash 1.7 or later, `npm run coverage` adds **Comments for
  colleagues**: document it, or mark it not applicable with a reason.

## 0.3.0

Updating a guide's kit with one command, an optional deploy from GitHub Actions, and fixes from
the example guide's report on the kit.

**Updating a guide's kit** (`npm run kit -- update`, `kit/playbook/07-refresh.md`)
- Shows what would change; `--apply` does it, on top of committed files only.
- Replaces the kit's own files and adds the template's new ones. Template files a guide never
  changed are updated; for those both sides changed, it shows the kit's change to bring over by
  hand. `package.json` gets the kit's new scripts and dependencies, then `npm install` runs.
- Tells the guide's own changes from the kit's by comparing with the guide's version as
  released. Edits a guide made inside `kit/` are listed before they're replaced.
- Ends with the CHANGELOG sections since the guide's version.
- `kit/manifest.json` now lists which files are the kit's, the template's and the guide's.
- Guides made with 0.2.0 or earlier run the new kit's command once: see the README.

**Deploying from GitHub Actions** (optional, `kit/templates/deploy.yml`): copied to
`.github/workflows/`, it runs `npm run deploy` on every push to `main`, with a token that can
deploy Workers and only read Access. Setting up Access and managing readers stay on the
developer's machine. `kit/playbook/08-publishing.md` has the steps. Tested from a private repo
on GitHub's free plan, on a test account, with exactly that token: the guide deployed and every
address asked for sign-in.

**Doctor** notes an npm older than 11.21: lockfiles it writes can fail `npm ci` on GitHub
Actions.

**Check** reads the articles before building, and names each component used without an import
(`<Screen>`, `<Fields>`, Starlight's), with the line and the import to add. The build's own
error for this was hard to read.

**Sample content** (`npm run sample:export`) is ready for EmDash's fix of the term translation
links `export-seed` leaves out ([emdash#5267](https://github.com/emdash-cms/emdash/issues/5267)):
terms the export already links are left as they are, instead of getting a link back that would
make the pair point at each other.

**The local copy** starts on a slow first run too: when `astro dev --background` gives up after
its fixed 30 seconds, the kit starts the server itself and waits for EmDash to answer.

**Screenshots** (`npm run shots`), from the example guide's report on the kit:
- `editMode: true` on a signed-in site shot turns on the toolbar's Edit mode. Every other
  signed-in shot starts with it off, so shots no longer depend on the order they run in.
- `signedOut: true` on an admin shot: the sign-in page, as someone not signed in sees it.
- The `to` step takes any selector, `text=` included, and scrolls inside the admin's scrolling
  area too.
- After a run, `screens.json` drops entries for shots that no longer exist, and the command
  lists images no shot list names.
- `kit/playbook/05-screenshots.md`: the whole admin sidebar (`height: 920` in EmDash 1.6), one
  block of an entry by its `data-block-key`, one name for one picture, slow screens, `pad`.

## 0.2.0

Publishing behind access control, cleaner screenshots, and a complete example guide.

**An example:** [emdash-client-guide-example](https://github.com/matterandmotion/emdash-client-guide-example)
is a finished guide for EmDash's marketing starter, written with this version by GLM 5.4 in
opencode, and reviewed and finished by Claude.

**Publishing on Cloudflare, behind Access** (`kit/playbook/08-publishing.md`)
- `wrangler.jsonc` in the template: the guide as static files on a Worker. It starts with a
  placeholder name the commands refuse, and with no address.
- `npm run access -- setup <people…>`:
  - creates the guide's Worker, still empty
  - creates an Access app on the Worker itself, which protects every address of it, previews
    included, with a reusable policy for the readers
  - turns on One-time PIN sign-in, and asks first when the account already has other Access
    apps
- `npm run access -- list | add | remove`: who can read the guide, who has signed in, seats in
  use. `remove` signs the person out at once and frees their seat. The list lives only in
  Cloudflare.
- `npm run deploy`:
  - refuses unless Access protects the Worker with no rule that lets everyone in, and no other
    Access app on one of its addresses (which Cloudflare checks first) lets people in without
    the list
  - runs `npm run check`, then a pinned `wrangler deploy` through `npx`, so guides don't
    install wrangler
  - waits 20 seconds, then asks every address (`workers.dev`, custom domains, routes, the latest
    preview) for a page 4 times without signing in
  - if any shows the guide, turns off the `workers.dev` address and previews, and fails
- `npm run deploy -- verify` runs that check alone.
- Credentials come from `--env-file <file outside the repo>`, the environment, or a
  git-ignored `.env`. The token is never printed.
- Every page also sends `X-Robots-Tag: noindex, nofollow` (`public/_headers`).
- Tested on a dedicated Cloudflare account with the `workers.dev` address:
  - a listed address gets a code and gets in, an unlisted one gets no code
  - `add` lets someone in; `remove` signs them out at once
  - a hostname app with a bypass rule is refused before deploying; when an exposure reaches
    the check, the lock turns the address off
- Custom domains rely on the same Worker-level Access app and are checked by `deploy`, but
  weren't tested on a real zone yet.

**Screenshots** (`npm run shots`)
- Times show in the website's own time zone (its setting, or UTC), not the developer's, so
  shots match what the client's editors see and don't give away where they were taken.
- After a shot's steps, the pointer moves away, so a click doesn't leave a hover style in the
  shot. A shot whose last step is `hover`, or a `hover` followed only by `wait`s, keeps it.
- A `panel` shot has no `pad` by default, so it no longer shows a sliver of the bar above.
- A part of the public site (`selector`) is captured with `pad` around it, and the site's fixed
  header and floating bars are hidden so they don't cover it.
- `kit/playbook/05-screenshots.md` lists where a shot differs from what readers see: stopped
  animations, moving dates, the local copy's new user, keyboard steps.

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
