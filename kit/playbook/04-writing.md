# 04 Writing

Goal: articles a client's editor can follow on their own, accurate for this site and this
EmDash version.

## Who you write for

People who know their website but not its code, and may never have used EmDash. They come to
the guide with a task ("change the photo on the home page") or a problem ("my change doesn't
show"). They read on a laptop next to the admin.

- **Write to them:** "you", short sentences, plain words. Steps as numbered lists, one action
  each.
- **Explain what they see,** in the admin and on the website, never how the code works.
- **Say why** when a rule would otherwise seem arbitrary ("Use landscape photos: the slideshow
  fills the screen and crops the rest").
- **Keep articles as long as they need to be, and no longer.** One article per task or page.
  Headings people can scan.

The guide's own copy style (tone, punctuation, words to avoid) follows the client and the
developer, not the kit. If the developer has preferences, they're in `NOTES.md`.

## Accuracy

Every statement must come from one of these, in this order of trust (`AGENTS.md` rule 1 points
here):

1. **The local copy's admin**, opened yourself or recorded by `npm run kit -- admin-map`, and
   as each role by `npm run kit -- roles`
2. **The website's code**: what each field does, defaults, what's fixed
3. **`src/data/site/`**, from `npm run discover`
4. **The installed EmDash** (`.local-site/site/node_modules/emdash`), for behaviour the admin
   doesn't show
5. **The EmDash docs**, for general behaviour: docs.emdashcms.com (an index for agents at
   docs.emdashcms.com/llms.txt; an MCP server with a `search_docs` tool at
   https://docs.emdashcms.com/mcp, if your tool connects to MCP servers). They describe the
   latest EmDash only. Check anything version-specific against 1 to 4, and against the
   `changes` that `npm run coverage -- --details` prints.

Reading the live website's public pages, as any visitor would, is fine for checking current
wording. Everything else comes from the local copy and the code.

If none of these answers something, ask the developer. Don't guess, and don't fill gaps from
general knowledge of other CMSs.

## Naming things

- **Admin labels** in bold, exactly as the admin shows them, capitals and all:
  - **Hero slides**
  - **Publish changes**
  - **Search Engine Verification**

  Leave out the admin's own "(optional)" suffix. When a label is very long, name the field in
  plain words and give the label once.
- **Places in the admin** as a path with ›:
  - **Content › Projects**
  - **Settings › General**
  - **Media**, then **Edit image**
- **Words the website shows**, in quotes, in the language of the page they're on, with the
  other language in brackets where it helps.
- **The client's own terms** (from `NOTES.md`) for their pages and content. The admin's labels
  stay as they are.
- **Code formatting** only for things readers type exactly: addresses (`/en/projects`), slugs
  (`home`), file names.

## What every article must say, where it applies

- **What happens when a field is empty:** the default the site shows, a fallback, or that the
  part disappears.
- **What's fixed in the design:** the parts visitors see that the admin can't change, and who to
  ask. Use the `contact` from `guide.config.json` ("email info@studio.example to change it").
- **Languages,** on a multilingual site: what each language has of its own and what they share,
  and what visitors see when a translation is missing. The field tables' Language column helps.
- **Limits:** required fields, lengths, how many rows a list takes, image sizes, upload size.
- **When visitors see a change:** on publish, after a cache, on a schedule.
- **Dangers,** in a `:::caution` box: entries that must never be unpublished or deleted, slugs
  that must not change, actions that can't be undone.

Don't explain how the site is built or hosted: no code, file paths, databases, servers or
deployments. Admin screens meant for developers (Content Types, API Tokens, Backups, Transfer
and the like) are described by what they are for and whether the client should use them, never
with real values. Never include a real token, key, password or private address. Don't describe
features the site doesn't have.

## Article recipes

### A page of the website ("Page by page")

1. **Frontmatter:** `title` (the page's name, as the client says it), `description` (what can
   be changed there), `sidebar.order` (the site's own order).
2. **First lines:**
   - `**Address:** /pricing` (every language's address on a multilingual site)
   - `**In the admin:** **Content › Pages**, entry **Pricing**`

   Then a screenshot of the whole page, for orientation.
3. **A table** mapping each part of the page, top to bottom, to its fields.
4. **One section per part, top to bottom:**
   - a screenshot of that part of the website
   - a screenshot of its fields in the admin
   - steps for the changes people make most
   - what's fixed, and what empty fields do
5. **"Good to know":** limits, what's fixed, what happens on publish.
6. **"All the fields":** `<Fields collection="…" />`, plus `rows=` tables for lists and
   `<Fields block="…" />` for block types used on the page.

### A task ("Adding a project", "Writing a post")

1. What you'll end up with, and what to have ready (pictures, texts).
2. Numbered steps from the first click to the published result, with a screenshot where the
   admin isn't obvious.
3. What to check on the website afterwards, and how to undo.

### A part of the admin (most checklist items)

Cover what `npm run coverage -- --details` lists for the item, **as this site has it**:
- which of its collections it applies to
- which admin areas are hidden here
- which role can do it, from `npm run kit -- roles` ([03](03-plan.md#what-each-role-sees))

Link to the "Page by page" articles rather than repeating them. Leave out what the site
doesn't use, and mark it not applicable in `coverage.json`.

### Welcome (`index.mdx`)

- What the guide is for
- The admin's address (`/_emdash/admin` on the site's address)
- The site in short: languages, the kinds of content, anything special such as a layout page
- Where to start (Starlight's `CardGrid` and `LinkCard`)
- **About the screenshots:** they come from a copy of the site on a developer's computer, so
  their content and dates can differ from the live site, while the fields, buttons and steps
  are the same. Say it if the content is sample content.

### What's fixed in the design (`help/`)

Everything visitors see that the admin can't change, grouped by place:
- the menu, the footer, the site's fixed words (a table per language on multilingual sites)
- the look and the movement
- settings the site ignores

End with who to ask, and what to tell them: the page's address, what you expected, what
happened, a screenshot.

### Troubleshooting (`help/`)

One section per symptom ("My change doesn't show on the website"), each with its likely
causes, most likely first, and what to do about each.

## Components and formatting

```mdx
import Fields from '@kit/components/Fields.astro';
import Screen from '@kit/components/Screen.astro';
import { Card, CardGrid, LinkCard, Steps } from '@astrojs/starlight/components';

<Screen name="pages/pricing-top" alt="The top of the Pricing page" />
<Screen name="start/panel-publish" alt="The Publish panel" width={320} />

<Fields collection="page_pricing" />
<Fields collection="page_pricing" from="hero_title" to="hero_image" notes={{ hero_title: 'Shown in capitals.' }} />
<Fields collection="services" rows="faq_items" />
<Fields block="faq_item" />

:::tip[Short title]
Advice that saves time.
:::
:::caution[Never delete the Home page entry]
Why, and what to do instead.
:::
```

- **Import every component an article uses,** as above, after the frontmatter. `npm run check`
  names a missing import before it builds.
- **`<Fields>`** labels come from the model. An unknown collection or field stops the build:
  run `npm run discover` after the site changes.
- **Every `<Screen>` needs alt text** that says what the screenshot shows. Screenshots not
  taken yet show as placeholders until `npm run shots`.
- **Links** go between articles with a trailing slash and an anchor where it helps:
  `[Publishing](/start/saving-and-publishing/#publish)`. Starlight makes anchors from headings:
  lowercase, words joined by hyphens, punctuation dropped. `npm run check` fails on links that
  don't resolve.
- **Every article** has a `description` in its frontmatter. Frontmatter is YAML: put a value in
  quotes when it contains a colon (`description: "The hero: headline and buttons"`), or the
  build fails.
- **Build as you go:** run `npm run check -- --no-build` after `npm run build`, or plain
  `npm run check`, every article or two. One broken article stops the whole build.

When you write an article, update `coverage.json` for the items it covers:
`"status": "documented", "where": "/pages/pricing/#the-hero"`.
