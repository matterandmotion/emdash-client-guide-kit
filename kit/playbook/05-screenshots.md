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

**One picture, one shot.** When two articles need the same picture, use the same `name` in both
rather than a second shot of the same thing.

```bash
npm run shots                  # every shot
npm run shots -- pages         # the shots in shots/pages.mjs
npm run shots -- pages:admin-  # those in pages.mjs whose name, or its part after the last /, starts with admin-
```

Each becomes `src/assets/screens/<name>.webp`. `src/assets/screens/screens.json` records the
EmDash version and website commit it came from. After renaming or removing a shot,
`npm run shots` lists the images no shot list names any more: delete those no article uses.

## What to capture

- **One orientation shot per article:** the whole website page, or the whole admin screen.
- **Then the parts:** a part of the page (`selector`) next to the fields that change it
  (`fields: [first, last]`, by slug). Fields are found by their admin label, so this works
  across EmDash versions.
- **One row of a list field** with `row: ['gallery', 0]` (the list's slug and the row, from 0).
- **Panels** of the editor, by their heading (`panel: 'Publish'`).
- **The website as a signed-in editor sees it,** with EmDash's toolbar, with `as: 'editor'` (or
  `signedIn: true`, as the Admin) on a site shot. Add `editMode: true` for the toolbar's Edit
  mode; every other signed-in shot starts with it off.
- **The sign-in page,** with `signedOut: true, path: '/_emdash/admin'`.
- **The whole admin sidebar:** the default window cuts it off before its last links. In EmDash
  1.6 to 1.8, `height: 920` shows it down to **Settings**.
- **A part of the editor by `selector`:** add `grow: true, block: 'center'` so the editor's
  sticky bar stays out of the picture. In the admin, `pad` applies only with `grow`. `main` is
  the admin's scrolling area, so `selector: 'main'` stops at the window's height: make the
  window taller instead.
- **A panel** can show its own top border along the top edge; `pad: -1` trims it.
- **The website's fixed header:** a `selector` hides fixed bars around the part it crops, so
  crop to the header itself (`selector: '.site-header'`), or take a short window.
- **One block of an entry,** in EmDash 1.6 to 1.8: `selector: "[data-block-key='<key>']"` with
  `grow: true, block: 'center'`, where `<key>` is the block's `_key` in the entry's content (in
  `sample/seed.json`). Expand it first with `actions`. `row` reaches only a collection's own
  lists; for a row of a list inside a block, expand the row and capture the block.
- **Menus and dialogs**, with `actions`, for example the account menu:
  `[['click', "button:has-text('Dev Admin')"], ['wait', 800]]` (as a role, its sample user's
  name, such as `Sample Editor`).
  - Something that loads the first time it's opened can take 3 to 4 seconds, such as the
    comment threads (EmDash 1.7 and later) in the website's Edit mode. Wait for it (`['wait', 4000]`) and look
    at the shot.
  - A block's menu in the editor: click its **⋯** button, `[aria-label='<Block> actions']`
    (for example `Hero actions`). From EmDash 1.7 the drag handle opens the same menu, hanging
    from the left.
  - A menu's items in EmDash 1.8: **Add items** is `button:has-text('Add items')`; an item's
    **⋯** menu is `[aria-label='Actions for <label>']` (for example `Actions for Pricing`), and
    its entries are `[role='menuitem']:has-text('Edit')`. In the Add items dialog, the source
    picker is `[role='combobox']`. Open the menu first with `['click', 'text=<menu label>']`
    from `/_emdash/admin/menus`.
  - In a list with a highlighted item (a search, a menu), readers take the highlight for the
    choice. Move it to the item the article names, for example with `['press', 'ArrowDown']`.
  - To work out the clicks for a screen you haven't shot before, try them in a throwaway list
    (`shots/probe.mjs`) and look at the pictures. Then delete the list and
    `src/assets/screens/probe/`. Selectors by visible text or by a button's label
    (`text=Show comments`, `[aria-label='Show comments']`) keep working best across versions.
  - A `text=` click can land on a label that does nothing, and the shot is still taken. For
    tabs use `[role='tab']:has-text('404 Errors')`; for a button with an icon,
    `role=button[name="Schedule" s]`.
  - A menu that opens upward from a `selector` crop is cut off: take the window, or crop to an
    element that holds both.
  - A collapsed panel (such as Revisions) needs a click on its heading before `panel:` can
    show its content.
  - Typing (`press`, a `/` in rich text) starts EmDash's autosave two seconds later. Shots
    block the save, and EmDash then shows "Failed to fetch" at the top. Keep the wait after the
    last key under 1.5 seconds.
  - Something that shows only while the pointer is over it (a row's handle and **⋯**) is lost
    when the kit resizes the window for `grow`, `field` or `fields`. Describe it in words, or
    take the window.
- **Show the state the article describes.**
  - For a draft: the sample keeps only published entries, so make a draft change on one entry
    in `sample/local-data.mjs` (see the template).
  - For an empty field: pick an entry where it's empty.
  - If no entry can show it, describe it in words instead of faking it.

## Whose view

Take each shot as the readers of its article see the admin. Without `as`, a shot is the Admin's
view: the whole sidebar and, in the editor, the Ownership panel. With `as: 'editor'` (or
`'author'`, `'contributor'`), it's that role's view, signed in as the local copy's sample user
for it ([03](03-plan.md#what-each-role-sees)):
- **Articles for the people who edit content** (pages, posts, media, menus): as the role most
  of them have, often `as: 'editor'`. As an Author or a Contributor, take the editor on an entry
  the sample user owns (`sampleUsers.<role>.owns`, [03](03-plan.md#what-each-role-sees)): any
  other entry shows read-only.
- **Articles for Admins** (Users, Settings, Redirects, the site's own plugins): without `as`.
- **The website with EmDash's toolbar:** `as` works on site shots too.

To take a whole list as one role, set it on every shot in it:
`export default [ … ].map((shot) => ({ as: 'editor', ...shot }))`. A shot that sets its own
`as` keeps it.

When a shot of one role shows something other readers don't have, say so in its alt text or
the text around it.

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
- no dialog, notice or loading spinner covers it. For a slow screen, add
  `wait: '<a selector for what should show>'`, or an `['wait', 1500]` step
- no sliver of the part above or beside it shows at an edge. Set a smaller `pad` (`0` for none),
  or capture an element inside the part
- no button shows that only focus brings out. The kit moves the pointer away after the actions,
  but focus stays where the last click left it. From EmDash 1.7 a field's comment button shows
  while focus is inside the field, for example over **Collapse all** after **Expand all**. End
  with `['click', 'h1']`, the entry's title in the editor's bar, to move focus out of the fields
- **nothing private is in it**

Be most careful with these screens. Crop them to what the article needs, or leave them out:
- **Users**, Bylines and the Ownership panel (names, email addresses)
- **Settings › API Tokens**, Self-Signup Domains and Email (token names, domains, addresses)
- **Form submissions** and comments
- **Any list** that shows people's names

The local copy's own users are fine to show: `Dev Admin` / `dev@emdash.local`, and the sample
users the kit makes for each role (`Sample Editor` / `editor@example.com`, or the names in
`sampleUsers`).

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
- **The local copy's users are new.** `Dev Admin` has never signed in with a passkey, has none,
  and wrote nothing ("Last login: Never", "No passkeys registered yet", "Unknown author"). The
  sample users wrote nothing either. A reader always sees their own. Crop those parts out, or
  say in the article what the reader sees instead.
- **Keyboard steps land where the screen says.** `End` moves to the end of the line as shown,
  not of the paragraph. Look at where the cursor ended up before trusting the shot.

## In articles

```mdx
<Screen name="pages/admin-pricing-hero" alt="The Hero fields of the Pricing entry" />
<Screen name="start/panel-publish" alt="The Publish panel" width={320} />
```

Shots are taken at twice their displayed size. A name with no file shows a
"Screenshot to come" box, and `npm run check` fails until the shot is taken.
