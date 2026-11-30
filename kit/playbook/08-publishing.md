# 08 Publishing

Publishing is the developer's decision. The guide builds to static files in `dist/`
(`npm run build`) that any static host can serve. Don't publish on your own.

## Keep it private

The guide describes how the client's site works, so the kit recommends:
- **A private repo** for the guide.
- **Access control in front of the published guide,** so only invited people can open it.
  Every page also carries `noindex, nofollow`, but that only asks search engines not to list
  it; it doesn't keep anyone out.

A public guide is possible, and is the developer's and client's call.

## The kit's recommended setup

Cloudflare Workers (static assets) with Cloudflare Access in front, so every address of the
guide, previews included, asks for an invited email address. A later version of the kit will
set this up and deploy with its own commands; this version doesn't have them yet, so follow the
developer's own setup.

## Before any publish

- `npm run check` passes.
- The developer has read the guide.
- If the host needs a list of who may read the guide, it lives with the host (for example in
  Cloudflare Access), never in this repo.
