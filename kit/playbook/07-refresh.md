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
   developer's database has the new content. If the local copy doesn't start, run
   `npm run kit -- doctor` first: it checks the machine and the guide's own packages (a guide
   cloned on another computer has none until `npm install`). Then read the lines of the dev
   server's log that the error shows.
3. **Discover again:** `npm run discover` lists every change to the admin, with `+`, `-` and `~`:
   - added or removed fields, collections, block types and plugin admin pages
   - renamed labels
   - choices
   - languages
   - the EmDash version

   Each line points at an article to update.
4. **When the EmDash version changed:**
   - run `npm run kit -- admin-map` and `npm run kit -- roles` again: what each role sees can
     change too
   - run `npm run coverage -- --details --all` and read the `changes` for versions between the
     old and the new one, for every item, the documented ones included
   - check every article that describes the admin itself, not only the site's pages: buttons,
     dialogs and menus change between versions
5. **Update coverage:** `npm run coverage` adds new items as todo and lists the ones that no
   longer apply. Remove those.
6. **Update the articles**, then **retake the screenshots:** all of them after an EmDash
   update, or the affected lists after a site change (`npm run shots -- pages`). A list is a
   file in `shots/`; `npm run shots -- --list` shows them all.
7. **Check and hand over** as in [06](06-check-and-review.md): `npm run check`, set
   `documented` to the new version and commit, update `NOTES.md`, and tell the developer what
   changed in the guide.

## A newer kit

A newer kit can know more about newer EmDash versions, and fixes the kit's commands. Updating
the kit is the developer's choice; the guide doesn't need it to keep working. If the site runs
an EmDash version newer than the kit's checklist has seen (`verifiedAgainst` in
`kit/checklist/`):
- say so to the developer
- rely on the local copy's admin and `admin-map`, which always show the real version

When the developer asks for the update:
1. **Commit the guide's work first.** The update must be a change of its own.
2. **See what would change:** `npm run kit -- update` (or `update 0.3.0` for one version).
   Nothing changes yet. Tell the developer:
   - files listed as **edited in this guide**: the update replaces them. Move what the guide
     needs out of `kit/` first, for example into `NOTES.md` or the guide's own files.
   - files **changed by both**: the update leaves them, and shows the kit's change
   - `package.json` entries left as they are
3. **Update:** `npm run kit -- update --apply`. It installs the guide's packages when
   `package.json` changed or they aren't installed yet, and ends with the kit's CHANGELOG since
   the guide's version. Do what its notes ask of a guide.
4. **Bring over the kit's changes** to the files changed by both, where they apply to this
   guide.
5. **Re-read `AGENTS.md` and the playbook chapters** the CHANGELOG names: they changed.
6. **`npm test`, then `npm run check`.** A newer checklist can list items `coverage.json`
   doesn't cover yet; document them or give a reason, as in step 5 of the refresh above.
7. **When the CHANGELOG says screenshots changed**, retake them (`npm run shots`) and look at
   each one again.
8. **Commit** the update as one change: "Update the kit to 0.3.0".

A guide made with 0.2.0 or earlier has no `update` command yet; the kit's README shows how to
run the new kit's once.
