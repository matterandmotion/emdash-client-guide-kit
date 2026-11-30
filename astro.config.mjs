// @ts-check
// The guide's Starlight settings. This file belongs to the guide: change the sidebar, the logo
// and the styles here. The title and description come from guide.config.json.
import { readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

const guide = JSON.parse(readFileSync(new URL('./guide.config.json', import.meta.url), 'utf8'));
const lang = guide.language || 'en';

/** A sidebar group listing every article in one folder of src/content/docs. */
const group = (label, directory) => ({ label, items: [{ autogenerate: { directory } }] });

export default defineConfig({
  // 4321 is usually the website's own dev server; the guide runs next to it.
  server: { port: 4322 },
  // .local-site holds a whole copy of the website: nothing there is part of the guide
  vite: { server: { watch: { ignored: ['**/.local-site/**'] } } },
  integrations: [
    starlight({
      title: guide.title,
      description: guide.description || undefined,
      // Starlight's interface words (search, "On this page") in the guide's language
      defaultLocale: 'root',
      locales: { root: { label: lang, lang } },
      customCss: ['./src/styles/custom.css'],
      // A private guide: ask search engines not to list it. Access control is what keeps it
      // private; this is only a second layer.
      head: [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex, nofollow' } }],
      lastUpdated: false,
      pagination: true,
      sidebar: [
        { label: 'Welcome', slug: 'index' },
        // one group per folder in src/content/docs, for example:
        // group('Getting started', 'start'),
      ],
    }),
  ],
});
