# 05 Screenshots

Goal: every screenshot the articles use, taken from the local copy, checked by eye, and easy to
take again.

## Lists, not one-offs

Screenshots are described in `shots/<group>.mjs`, one file per sidebar group (`start.mjs`,
`pages.mjs`…), so all of them can be taken again after the site or EmDash changes:

```js
// shots/pages.mjs
const PRICING = ['page_pricing', 'pricing'];          // [collection, slug or id, locale?]

export default [
  { name: 'pages/pricing', kind: 'site', path: '/pricing' },                       // the whole page
  { name: 'pages/pricing-hero', kind: 'site', path: '/pricing', selector: '.hero' }, // one part of it
  { name: 'pages/admin-pricing-hero', entry: PRICING, fields: ['hero_title', 'hero_image'] },
  { name: 'pages/admin-pricing-seo', entry: PRICING, panel: 'SEO' },
  { name: 'start/list-projects', list: 'projects', selector: 'main', height: 520 },
];
```

`npm run kit -- help shots` explains every option. Note that a shot's `width` is the browser
window's width; `<Screen width>` in an article is how wide the picture shows.

```bash
npm run shots                  # every shot
npm run shots -- pages         # the shots in shots/pages.mjs
npm run shots -- pages:admin-  # those in pages.mjs whose name, or its part after the last /, starts with admin-
```

Each becomes `src/assets/screens/<name>.webp`. `src/assets/screens/screens.json` records the
EmDash version and website commit it came from.

## What to capture

- **One orientation shot per article:** the whole website page, or the whole admin screen.
- **Then the parts:** a part of the page (`selector`) next to the fields that change it
  (`fields: [first, last]`, by slug). Fields are found by their admin label, so this works
  across EmDash versions.
- **One row of a list field** with `row: ['gallery', 0]` (the list's slug and the row, from 0).
- **Panels** of the editor, by their heading (`panel: 'Publish'`).
- **The website as a signed-in editor sees it,** with EmDash's toolbar, with `signedIn: true`
  on a site shot.
- **A part of the editor by `selector`:** add `grow: true, block: 'center'` so the editor's
  sticky bar stays out of the picture.
- **Menus and dialogs**, with `actions`, for example
  `[['click', "button:has-text('Dev Admin')"], ['wait', 800]]`.
- **Show the state the article describes.**
  - For a draft: the sample keeps only published entries, so make a draft change on one entry
    in `sample/local-data.mjs` (see the template).
  - For an empty field: pick an entry where it's empty.
  - If no entry can show it, describe it in words instead of faking it.

## What can't be shown

Shots are read-only:
- every admin request that would save, publish or delete is blocked
- the browser can't load anything from the live site's domains (`site.url` and the domains in
  the site's config)

So a shot can open, click and look, but can't show a change being saved or published. Show the
button, or the confirmation dialog before it's confirmed, and describe the result in words.

## Look at every one: check can't

`npm run check` reads the guide's text, not its images. Open every screenshot and check:
- it shows what the alt text says, and the part you meant is in the frame
- no dialog, notice or loading spinner covers it
- **nothing private is in it**

Be most careful with these screens. Crop them to what the article needs, or leave them out:
- **Users**, Bylines and the Ownership panel (names, email addresses)
- **Settings › API Tokens**, Self-Signup Domains and Email (token names, domains, addresses)
- **Form submissions** and comments
- **Any list** that shows people's names

The local copy's own user is `Dev Admin` / `dev@emdash.local`, which is fine to show.

The kit dismisses EmDash's welcome dialog and its "new version available" notice; anything
else may need an `actions` step.

## Where a shot differs from what readers see

Write the text around these differences, and check the alt text says only what the shot shows:
- **Animations are stopped.** Shots are taken the way the site looks to a visitor who asks for
  less motion. A moving part, such as a scrolling row of logos, shows still, and controls that
  exist only for the movement (a pause button) are missing. Describe the movement from the code.
- **Times are in the website's time zone,** or UTC when it has none, not the developer's.
- **Dates move on.** "23 hours ago", today's date in a calendar, or a scheduled entry change
  every time a shot is retaken. Keep sample entries dated relative to today (in
  `sample/local-data.mjs`), and don't write text that depends on the dates in a shot.
- **The local copy's user is new.** `Dev Admin` has never signed in with a passkey, has none,
  and wrote nothing ("Last login: Never", "No passkeys registered yet", "Unknown author"). A
  reader always sees their own. Crop those parts out, or say in the article what the reader
  sees instead.
- **Keyboard steps land where the screen says.** `End` moves to the end of the line as shown,
  not of the paragraph. Look at where the cursor ended up before trusting the shot.

## In articles

```mdx
<Screen name="pages/admin-pricing-hero" alt="The Hero fields of the Pricing entry" />
<Screen name="start/panel-publish" alt="The Publish panel" width={320} />
```

Shots are taken at twice their displayed size. A name with no file shows a
"Screenshot to come" box, and `npm run check` fails until the shot is taken.
