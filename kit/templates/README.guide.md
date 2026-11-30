# <Client>: Website Guide

The guide for <the client's team>: how to update <the website's address> in the EmDash admin,
page by page, with screenshots. Built with [Starlight](https://starlight.astro.build) and
[emdash-client-guide-kit](https://github.com/matterandmotion/emdash-client-guide-kit).
<Where it's published, and that only invited people can open it.>

## Working on it

```bash
npm install
npx playwright install chromium   # once per machine, for screenshots
npm run dev                       # the guide at http://localhost:4322
npm run check                     # builds and checks it; must pass before publishing
```

Agents start at [AGENTS.md](AGENTS.md). This guide's own decisions are in [NOTES.md](NOTES.md).

- The website repo: `<site.repo in guide.config.json>`, documented at the commit and EmDash
  version in `guide.config.json` → `documented`.
- The local copy of the website (`npm run site`) is where screenshots and field tables come
  from. It never touches the live site.

## When the website changes

See [kit/playbook/07-refresh.md](kit/playbook/07-refresh.md): `npm run site`, `npm run discover`,
update the articles, `npm run shots`, `npm run check`.

## Publishing

<How and where the guide is published, and who manages who can read it. With the kit's
Cloudflare setup ([kit/playbook/08-publishing.md](kit/playbook/08-publishing.md)):
`npm run deploy` publishes it, and `npm run access -- list | add | remove` manages its
readers; both take `--env-file` with the Cloudflare account's token.>
