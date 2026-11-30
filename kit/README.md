# kit/

This folder belongs to the kit. Don't change it in a guide: a later version of the kit replaces it
as a whole. Everything about the client and their website lives outside it, in the guide's own
files:

- `guide.config.json` and `astro.config.mjs`
- `src/`, `shots/` (the screenshot lists) and `sample/` (the sample content)

| Folder | What it holds |
| --- | --- |
| `bin/kit.mjs` | The command line: `npm run kit -- help` |
| `commands/` | One file per command |
| `components/` | Astro components for the articles, imported as `@kit/components/…` |
| `lib/` | Code the commands share |
| `schema/` | JSON schemas for the guide's own files |
| `test/` | The kit's tests: `npm test` |

## Rules every command follows

- **The website repo is only read.** Files come from a commit (`git show`, `git archive`), never
  from its working tree. The website's own databases, uploads and settings are never opened,
  except to copy them when a command says it does.
- **Only localhost.** Commands that talk to a running website refuse any address except
  `localhost` and `127.0.0.1`.
- **No Cloudflare credentials.** The local copy of the website runs without them, so it can't
  reach a real Cloudflare account even by mistake.
