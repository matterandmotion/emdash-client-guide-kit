# emdash-client-guide-kit

A kit for writing a website guide for a client's [EmDash](https://emdashcms.com) site: a private
[Starlight](https://starlight.astro.build) site that shows the client's team how to run their
website in the EmDash admin, page by page, with screenshots and field tables taken from the site
itself.

It's made for EmDash developers and their coding agents, whatever the tool or model: `AGENTS.md`
is the entry point. Each guide documents the EmDash version its site runs, and never asks the
site to upgrade.

**Status:** in development. Not ready to use yet.

## Working on the kit

Needs Node 22.12 or newer (`.node-version` says 24), git and tar.

```bash
npm install
npm test                  # the kit's own tests
npm run build             # the guide builds
npm run kit -- help       # the kit's commands
npm run kit -- doctor     # checks guide.config.json and the website repo it names
```

`kit/` belongs to the kit; everything else belongs to a guide made from it. See
[kit/README.md](kit/README.md).

## License

[MIT](LICENSE)
