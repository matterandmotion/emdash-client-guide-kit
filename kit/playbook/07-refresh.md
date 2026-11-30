# 07 Refresh: when the website changes

Goal: the guide describes the website again after its code, its content model or its EmDash
version changed. Nothing here upgrades EmDash or changes the website; the guide follows the
site.

## When

The developer asks, usually after a release of the website. `guide.config.json` →
`documented` says what the guide describes now; `npm run kit -- doctor` shows whether the
website has moved on since.

## Steps

1. **See what changed in the code.** In the website repo (read-only):

   ```bash
   git log --oneline <documented.siteCommit>..<site.ref>
   git diff --stat <documented.siteCommit>..<site.ref>
   ```

   Read the changes to pages, components, the seed and the config. Note which articles they
   touch.
2. **Rebuild the local copy:** `npm run site`. It unpacks the new commit and reinstalls when
   the dependencies changed. When the model changed, `sample/seed.json` may need new fields or
   fail to seed; see [02](02-local-copy.md#when-seeding-fails). Export it again if the
   developer's database has the new content.
3. **Discover again:** `npm run discover` lists every change to the admin, with `+`, `-` and `~`:
   - added or removed fields, collections, block types and plugin admin pages
   - renamed labels
   - choices
   - languages
   - the EmDash version

   Each line points at an article to update.
4. **When the EmDash version changed:**
   - run `npm run kit -- admin-map` again
   - run `npm run coverage -- --details --all` and read the `changes` for versions between the
     old and the new one, for every item, the documented ones included
   - check every article that describes the admin itself, not only the site's pages: buttons,
     dialogs and menus change between versions
5. **Update coverage:** `npm run coverage` adds new items as todo and lists the ones that no
   longer apply. Remove those.
6. **Update the articles**, then **retake the screenshots:** all of them after an EmDash
   update, or the affected lists after a site change (`npm run shots -- pages`).
7. **Check and hand over** as in [06](06-check-and-review.md): `npm run check`, set
   `documented` to the new version and commit, update `NOTES.md`, and tell the developer what
   changed in the guide.

## A newer kit

A newer kit can know more about newer EmDash versions. Updating the kit is the developer's
choice; the guide doesn't need it to keep working. If the site runs an EmDash version newer
than the kit's checklist has seen (`verifiedAgainst` in `kit/checklist/`):
- say so to the developer
- rely on the local copy's admin and `admin-map`, which always show the real version
