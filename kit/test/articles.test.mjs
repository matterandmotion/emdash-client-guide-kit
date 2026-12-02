import { test } from 'node:test';
import assert from 'node:assert/strict';
import { componentsWithoutImport } from '../lib/articles.mjs';

test('finds components an article uses without importing them, with the import to add', () => {
  const text = `---
title: "Signing in: the basics"
description: Uses <Screen> in the frontmatter, which isn't a component
---
import { Steps, LinkCard as Link } from '@astrojs/starlight/components';
import Fields from '@kit/components/Fields.astro';

Text with \`<Screen>\` in code, and {/* <Card> in a comment */}.

\`\`\`mdx
<Screen name="in/a-code-block" alt="x" />
\`\`\`

<Steps>
1. One
</Steps>

<Link title="x" href="/" />
<Fields collection="pages" />

<Screen name="start/editor" alt="The editor" />

And <Card title="x">inline</Card> and <Mystery />.
`;
  assert.deepEqual(componentsWithoutImport(text), [
    { name: 'Screen', line: 21, fix: "import Screen from '@kit/components/Screen.astro';" },
    { name: 'Card', line: 23, fix: "import { Card } from '@astrojs/starlight/components';" },
    { name: 'Mystery', line: 23, fix: null },
  ]);
});

test('an article with its imports passes', () => {
  const text = "---\ntitle: x\n---\n\nimport Screen from '@kit/components/Screen.astro';\nimport * as Kit from './kit.js';\n\n<Screen name=\"a/b\" alt=\"x\" />\n";
  assert.deepEqual(componentsWithoutImport(text), []);
});
