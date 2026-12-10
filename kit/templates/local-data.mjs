/**
 * An example of sample/local-data.mjs: data a seed can't hold, added to the LOCAL copy of the
 * website after each fresh seeding. Copy it to sample/local-data.mjs and change it;
 * `npm run site` runs it once per fresh database, so after a change, run `npm run site -- reset`.
 *
 * It receives:
 *   url     the local copy's address (http://localhost:<port>): the only address to use
 *   token   an API token for the local copy's admin
 *   emdash  the site's own EmDash CLI, bound to the local copy:
 *           await emdash('content', 'list', 'projects') returns the parsed JSON
 *   log     prints a line
 *   ids     sample/ids.json: term IDs the sample stores as plain values, and the term each named
 *
 * People in sample data are always made up: Jane Example, jane@example.com, +1 555 0100.
 *
 * Don't send the website's own forms from here unless you've read the form's handler and it
 * only writes to the site's own database. A handler that emails, or forwards to a form service,
 * a CRM or a webhook, would send the sample to real people even from the local copy.
 */
export default async function addLocalData({ url, token, emdash, log, ids }) {
  // EmDash's API, with the admin token
  // (auth: false for what a visitor may do, such as leaving a comment)
  const api = async (method, path, body, { auth = true } = {}) => {
    const response = await fetch(`${url}/_emdash/api${path}`, {
      method,
      headers: { ...(auth ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', 'X-EmDash-Request': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await response.json().catch(() => null);
    if (!response.ok || json?.success === false) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(json?.error ?? json)}`);
    return json?.data ?? json;
  };

  // Site Status like the live site's, when it's still in staging (sites that have Site Status)
  // await api('POST', '/settings', { staging: true });

  // Term IDs the sample stores as plain values (sample/ids.json, written by sample:export):
  // find each term's new ID by taxonomy, slug and locale.
  // for (const [oldId, term] of Object.entries(ids.terms ?? {})) {
  //   const { terms } = await api('GET', `/taxonomies/${term.taxonomy}/terms?locale=${term.locale}`);
  //   const now = terms.find((t) => t.slug === term.slug);   // now.id, now.translationGroup
  // }

  // A draft change on a published entry, for screenshots of drafts: get the entry (with its
  // revision token), then update it as a draft. Nothing is published.
  const list = await emdash('content', 'list', 'projects', '--limit', '1');
  const entry = list.items?.[0];
  if (entry) {
    const current = await emdash('content', 'get', 'projects', entry.id, '--raw');
    await emdash('content', 'update', 'projects', entry.id, '--rev', current._rev, '--draft', '--data', JSON.stringify({ title: `${current.data.title} (draft)` }));
    log(`  a draft change on ${entry.slug ?? entry.id}`);
  }

  // Editorial comments (EmDash 1.7 and later), for screenshots of a review: a thread on a field
  // and a reply, from the local copy's own user. An anchor is { type: 'entry' } or
  // { type: 'field', field: '<field slug>' }.
  // if (entry) {
  //   const thread = await api('POST', `/content/projects/${entry.id}/threads`, { anchor: { type: 'field', field: 'title' }, body: 'Should the title name the city?' });
  //   await api('POST', `/content/projects/${entry.id}/threads/${thread.id}/comments`, { body: 'Yes, it does now.' });
  //   log(`  a comment thread on ${entry.slug ?? entry.id}`);
  // }

  // An owner for seeded entries, which have none: the Ownership panel and the list's author
  // filter then show the local copy's own user instead of "Unassigned".
  // const me = await api('GET', '/auth/me');
  // for (const item of list.items ?? []) await api('PUT', `/content/projects/${item.id}`, { authorId: me.id });

  // A made-up byline, credited on an entry, with a role label
  // const byline = await api('POST', '/admin/bylines', { slug: 'jane-example', displayName: 'Jane Example' });
  // if (entry) await api('PUT', `/content/projects/${entry.id}`, { bylines: [{ bylineId: byline.id, roleLabel: 'Photography' }] });

  // Comments from visitors, on a collection that has comments on: sent as a visitor would, then
  // one approved, so the website shows it and the Comments screen has one in each tab
  // if (entry) {
  //   const comment = await api('POST', `/comments/projects/${entry.id}`, { authorName: 'Jane Example', authorEmail: 'jane@example.com', body: 'Lovely work.' }, { auth: false });
  //   await api('PUT', `/admin/comments/${comment.id}/status`, { status: 'approved' });
  //   await api('POST', `/comments/projects/${entry.id}`, { authorName: 'Sam Example', authorEmail: 'sam@example.com', body: 'Is this open to visitors?' }, { auth: false });
  // }
}
