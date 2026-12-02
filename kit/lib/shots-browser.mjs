/**
 * The browser side of `kit shots`: finding the parts of the EmDash admin and the website to
 * capture. Kept apart from the command so the page scripts can be read in one place.
 */

/** Hides Astro's dev toolbar, which isn't part of the site. */
export const HIDE_DEV_TOOLBAR = `
document.addEventListener('DOMContentLoaded', () => {
  const s = document.createElement('style');
  s.textContent = 'astro-dev-toolbar, astro-dev-overlay { display: none !important; }';
  document.head.appendChild(s);
});`;

/**
 * The rectangle around a run of fields in the entry editor. Fields are found by their label as the
 * admin shows it; when the editor lists exactly the model's fields, by their position instead.
 * @param {{ indices: number[], labels: string[], count: number }} arg
 */
export function fieldRect({ indices, labels, count }) {
  const list = document.querySelector('.emdash-editor-page fieldset > div') ?? document.querySelector('form fieldset > div');
  if (!list) return { error: 'no field list on this page (is it an entry editor?)' };
  const kids = [...list.children];
  const clean = (t) => t.replace(/\s+/g, ' ').replace(/\s*\((optional|required)\)\s*$/i, '').replace(/\s*\*\s*$/, '').trim();
  // a field's label, or (for lists, whose heading reads "Label(4 items)") its first line
  const labelsOf = (el) => {
    const l = el.querySelector('label, legend, [data-field-label]');
    const first = clean((el.innerText ?? '').split('\n')[0].replace(/\(\d+ items?\)\s*$/i, ''));
    return [l ? clean(l.innerText) : '', first];
  };
  let els;
  if (kids.length === count) els = indices.map((i) => kids[i]);
  else {
    els = labels.map((label) => kids.find((k) => labelsOf(k).includes(clean(label))));
    const missing = labels.filter((_, i) => !els[i]);
    if (missing.length) return { error: `the editor shows no field labelled ${missing.map((m) => `"${m}"`).join(', ')}` };
  }
  els[0].scrollIntoView({ block: 'start' });
  const rs = els.map((e) => e.getBoundingClientRect());
  return { x: Math.min(...rs.map((r) => r.left)), y: Math.min(...rs.map((r) => r.top)), r: Math.max(...rs.map((r) => r.right)), b: Math.max(...rs.map((r) => r.bottom)) };
}

/**
 * The rectangle around one row of a list field, found by labels (the list's, then its first row
 * field's), so it works whatever markup the EmDash version uses.
 * @param {{ label: string, rowLabel: string, index: number }} arg
 */
export function rowRect({ label, rowLabel, index, fieldIndex, count }) {
  const clean = (t) => t.replace(/\s+/g, ' ').replace(/\s*\((optional|required)\)\s*$/i, '').replace(/\s*\*\s*$/, '').trim();
  const list = document.querySelector('.emdash-editor-page fieldset > div') ?? document.querySelector('form fieldset > div');
  if (!list) return { error: 'no field list on this page (is it an entry editor?)' };
  const kids = [...list.children];
  const heading = (el) => clean((el.innerText ?? '').split('\n')[0].replace(/\(\d+ items?\)\s*$/i, ''));
  const field = kids.length === count ? kids[fieldIndex] : kids.find((k) => heading(k) === clean(label));
  if (!field) return { error: `the editor shows no list "${label}"` };
  const isRowLabel = (l) => clean(l.innerText ?? '') === clean(rowLabel);
  const found = [...field.querySelectorAll('label, legend')].filter(isRowLabel);
  if (index >= found.length) return { error: `"${label}" shows ${found.length} rows; no row ${index}` };
  // the row: the largest ancestor of its first field's label that holds no other row's label
  let row = found[index];
  while (row.parentElement && row.parentElement !== field && [...row.parentElement.querySelectorAll('label, legend')].filter(isRowLabel).length === 1) row = row.parentElement;
  row.scrollIntoView({ block: 'center' });
  const r = row.getBoundingClientRect();
  return { x: r.left, y: r.top, r: r.right, b: r.bottom };
}

/** The rectangle around a panel of the editor's right-hand column, found by its heading. */
export function panelRect(title) {
  const h =
    [...document.querySelectorAll('h2, h3, h4')].find((e) => e.innerText.trim() === title) ||
    [...document.querySelectorAll('button, summary, span, div')].find((e) => e.children.length <= 2 && e.innerText.trim() === title);
  if (!h) return { error: `no panel "${title}"` };
  // climb to the item of the right-hand column (which holds several panels)
  let el = h;
  while (el.parentElement && el.parentElement.children.length < 4) el = el.parentElement;
  el.scrollIntoView({ block: 'start' });
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, r: r.right, b: r.bottom };
}

/** The rectangle around the first element matching a selector. */
export function selectorRect([selector, block]) {
  const el = document.querySelector(selector);
  if (!el) return { error: `nothing matches ${selector}` };
  el.scrollIntoView({ block });
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, r: r.right, b: r.bottom };
}

/** Scrolls through a page so lazy images load and scroll animations finish, then back to the top. */
export async function loadWholePage() {
  const step = Math.round(innerHeight * 0.6);
  for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
    scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 120));
  }
  const loaded = Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.addEventListener('load', r); img.addEventListener('error', r); }))));
  await Promise.race([loaded, new Promise((r) => setTimeout(r, 20000))]);
  scrollTo(0, 0);
}

/** Waits for the images in view (the admin's thumbnails load through the image endpoint). */
export async function visibleImages() {
  const inView = [...document.images].filter((img) => {
    const r = img.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && r.width > 0;
  });
  const loaded = Promise.all(inView.map((img) => (img.complete ? null : new Promise((r) => { img.addEventListener('load', r); img.addEventListener('error', r); }))));
  await Promise.race([loaded, new Promise((r) => setTimeout(r, 20000))]);
}

/** True once the admin no longer shows a loading screen. */
export function adminReady() {
  const t = document.body?.innerText ?? '';
  return !(t.includes('Loading configuration') || t.includes('Loading...') || t.includes('Loading…'));
}

/**
 * Hides the page's fixed and sticky parts (a floating header, a cookie bar) that aren't part of
 * `target`, so they don't cover a captured part of the page. Runs in the page.
 */
export function hideFloatingAround(target) {
  let hidden = 0;
  for (const el of document.querySelectorAll('body *')) {
    const { position } = getComputedStyle(el);
    if ((position === 'fixed' || position === 'sticky') && !el.contains(target) && !target.contains(el)) {
      el.style.setProperty('visibility', 'hidden', 'important');
      hidden++;
    }
  }
  return hidden;
}
