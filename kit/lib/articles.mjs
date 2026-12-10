/**
 * Reads the guide's articles (src/content/docs) for mistakes the build reports badly, so
 * `kit check` can name the file, the line and the fix before building.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Where the components an article may use come from. */
export const COMPONENT_SOURCES = {
  Screen: '@kit/components/Screen.astro',
  Fields: '@kit/components/Fields.astro',
  ...Object.fromEntries(['Aside', 'Badge', 'Card', 'CardGrid', 'FileTree', 'Icon', 'LinkButton', 'LinkCard', 'Steps', 'TabItem', 'Tabs'].map((name) => [name, '@astrojs/starlight/components'])),
};

/** The article's text with frontmatter, code and comments blanked out, line numbers kept. */
function prose(text) {
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  return text
    .replace(/^---\n[\s\S]*?\n---(?=\n|$)/, blank)
    .replace(/^(\s*)(```|~~~)[\s\S]*?^\1\2[^\n]*$/gm, blank)
    .replace(/`[^`\n]*`/g, blank)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank);
}

/**
 * Components an MDX article uses without importing them: [{ name, line, fix }]. `fix` is the
 * import to add, when the component is one the kit knows.
 */
export function componentsWithoutImport(text) {
  const body = prose(text);
  const declared = new Set();
  // import A from '…'; import { B, C as D } from '…'; import * as E from '…'; and mixes
  for (const [, clause] of body.matchAll(/^import\s+([\s\S]+?)\s+from\s+['"][^'"]+['"];?\s*$/gm)) {
    for (const part of (clause.match(/\{([\s\S]*)\}/)?.[1] ?? '').split(',')) {
      const name = part.split(/\s+as\s+/).at(-1).trim();
      if (name) declared.add(name);
    }
    const star = clause.match(/\*\s+as\s+(\w+)/);
    if (star) declared.add(star[1]);
    const rest = clause.replace(/\{[\s\S]*\}/, '').replace(/\*\s+as\s+\w+/, '').replace(/,/g, ' ').trim();
    if (rest) declared.add(rest.split(/\s+/)[0]);
  }
  for (const [, name] of body.matchAll(/^export\s+(?:const|let|function)\s+([A-Z]\w*)/gm)) declared.add(name);
  const missing = new Map();
  for (const match of body.matchAll(/<([A-Z][A-Za-z0-9]*)(?=[\s/>])/g)) {
    const name = match[1];
    if (declared.has(name) || missing.has(name)) continue;
    const line = body.slice(0, match.index).split('\n').length;
    const source = COMPONENT_SOURCES[name];
    const fix = !source ? null : source.endsWith('.astro') ? `import ${name} from '${source}';` : `import { ${name} } from '${source}';`;
    missing.set(name, { name, line, fix });
  }
  return [...missing.values()];
}

/**
 * Frontmatter values YAML can't read, as [{ line, key }]: an unquoted value with ": " in it,
 * such as `description: The hero: headline and buttons`. The build's own error for this names
 * neither the article nor the fix.
 */
export function unquotedColons(text) {
  const match = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) return [];
  const out = [];
  match[1].split('\n').forEach((raw, i) => {
    const m = raw.match(/^\s*(?:-\s+)?([\w-]+):\s+(.*)$/);
    if (!m) return;
    const value = m[2].trim();
    if (/^['"[{|>&*!]/.test(value)) return;
    if (/:\s/.test(value) || value.endsWith(':')) out.push({ line: i + 2, key: m[1] });
  });
  return out;
}

/** Every .mdx article under `dir`, relative to `root`. */
export function mdxArticles(dir, root) {
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...mdxArticles(path, root));
    else if (entry.name.endsWith('.mdx')) out.push(relative(root, path));
  }
  return out.sort();
}

/** Problems in the articles' source, as lines for `kit check`. */
export function articleProblems(root) {
  const problems = [];
  for (const rel of mdxArticles(join(root, 'src', 'content', 'docs'), root)) {
    const text = readFileSync(join(root, rel), 'utf8');
    for (const { line, key } of unquotedColons(text)) {
      problems.push(`${rel}:${line} has a colon in its ${key}, which YAML can't read: put the value in double quotes, e.g. ${key}: "…"`);
    }
    for (const { name, line, fix } of componentsWithoutImport(text)) {
      problems.push(`${rel}:${line} uses <${name}> without importing it${fix ? `. Add near the top, after the frontmatter: ${fix}` : ''}`);
    }
  }
  return problems;
}
