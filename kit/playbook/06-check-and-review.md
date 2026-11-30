# 06 Check, and hand over for review

Goal: `npm run check` passes, the developer has read the guide, and the guide records what it
describes.

## npm run check

```bash
npm run check                 # builds the guide, then checks it
npm run check -- --no-build   # checks the last build
```

| It fails on | Fix |
| --- | --- |
| `coverage: … still to do` | Write the article, or mark the item `not-applicable` with a reason a reviewer can check |
| `coverage: … no heading or anchor` | The `where` in `coverage.json` points at an anchor that doesn't exist; match the heading |
| `fields: … in no <Fields> table` | Add the fields to a table, or list them under `"fields"` in `coverage.json` with the reason (e.g. "Internal title: the website never shows it") |
| `screenshots: still to take` | Add the shot to `shots/` and run `npm run shots` |
| `links: …` | Fix the link or the heading it points at |
| `privacy: email address …` | Remove it, or, if it's the client's public address and meant to be there, add it to `privacy.allow` in `guide.config.json` |
| `privacy: an EmDash API token / a local address …` | Remove it. A localhost address usually means text copied from the local copy |

`check` reads the built pages' text. It can't see inside screenshots: those you check by eye
([05](05-screenshots.md#look-at-every-one-check-cant)).

It also warns about:
- **Screenshots taken from another EmDash version or website commit:** retake them.
- **`documented` in `guide.config.json` differing from what discovery found:** set it when the
  guide describes the site (below).
- **`deferred` items:** they're allowed, but say so to the developer.

## Read it yourself first

Run `npm run dev` (the guide at http://localhost:4322) and read the guide as the client would:
- Does every page answer "how do I change this"?
- Do the screenshots match the text?
- Are the steps in the right order?

## Hand over

1. Set `documented` in `guide.config.json` to what the guide now describes:
   - `emdash`: the version in `src/data/site/profile.json`
   - `siteCommit`: the commit in `src/data/site/profile.json`
2. Update `NOTES.md` with anything the next agent needs.
3. Commit, and tell the developer:
   - what the guide covers
   - what you marked not applicable or deferred, and why
   - anything you weren't sure about, with the article it's in
   - questions only they or the client can answer

The developer reads the guide before it goes to the client. Publishing is theirs to do
([08 Publishing](08-publishing.md)).
