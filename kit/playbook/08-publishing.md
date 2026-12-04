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

## For the agent

- **Only when the developer asks.** Don't deploy, and don't change who can read the guide, on
  your own.
- **Never ask for the API token in chat.** Ask the developer to put it in a file outside the
  repo (below) and tell you the path.
- **The list of readers lives in Cloudflare only.** Don't write their addresses into the repo,
  `NOTES.md` or the guide.

## The kit's recommended setup: Cloudflare Workers behind Access

The guide is published as static files on a Cloudflare Worker, with a Cloudflare Access app
on the Worker itself. That one app protects every address the Worker has: its `workers.dev`
address, custom domains, routes and preview addresses. Readers sign in with a code that
Cloudflare emails them. Codes only go to addresses on the list.

Two commands do it, both reading `wrangler.jsonc`:
- `npm run access` sets up the Access app and manages who can read the guide.
- `npm run deploy` publishes the guide, then checks it from outside.

### Once per Cloudflare account (the developer)

1. **Pick the account.** Either:
   - **The client's own account.** The client then owns the guide and the list of who reads
     it.
   - **The developer's own account.** Easier for the developer when there are many guides.
     Every client's readers then share that account's 50 free seats (below).
2. **Workers:** open **Workers & Pages** in the dashboard once. If it asks, choose the
   account's `workers.dev` subdomain.
3. **Zero Trust:** open **Zero Trust**, choose a team name and the **Free** plan.
   - The Free plan (up to 50 users) still asks for a valid payment method. Nothing is charged
     on the Free plan, but the setup doesn't finish without one.
   - A new team only lets members of the Cloudflare account sign in. `npm run access -- setup`
     turns on **One-time PIN** (codes by email) so the client's team can sign in too.
4. **An API token:** **My Profile › API Tokens › Create Token**:
   - start from the **Edit Cloudflare Workers** template
   - add **Account › Access: Apps and Policies › Edit**
   - add **Account › Access: Organizations, Identity Providers, and Groups › Edit**
   - under **Account Resources**, include only this account
5. **Keep the token out of the repo and out of chat.** Put it in a file outside the repo, with
   the account ID (on the account's home page):

   ```bash
   mkdir -p ~/.config/cloudflare && chmod 700 ~/.config/cloudflare
   # then create ~/.config/cloudflare/client.env holding these two lines:
   #   CLOUDFLARE_ACCOUNT_ID=...
   #   CLOUDFLARE_API_TOKEN=...
   chmod 600 ~/.config/cloudflare/client.env
   ```

   Pass it to the commands with `--env-file ~/.config/cloudflare/client.env`. The commands
   also read the two values from the environment, or from the guide's `.env`, which git
   ignores.

**Seats:** someone uses a seat the first time they sign in, and keeps it until it's freed.
`npm run access -- list` shows how many are in use, and `remove` frees a seat.

### Publishing a guide

1. **Name the guide's Worker** in `wrangler.jsonc` (`"name"`), for example
   `acme-website-guide`. Another guide deployed to the same account under the same name would
   replace this one, so the commands refuse the template's placeholder.
2. **Set up Access, with the first readers:**

   ```bash
   npm run access -- setup ana@client.com @client.com --env-file ~/.config/cloudflare/client.env
   ```

   Readers are email addresses, or `@domain` for everyone at a domain. The command:
   - turns on One-time PIN sign-in, if it isn't on yet
   - creates the guide's Worker, still empty and without an address
   - creates the reusable policy "<name> readers" and the Access app "Website guide: <name>"
   - turns on the `workers.dev` address in `wrangler.jsonc` (commit that change)

   If the account already has other Access apps and One-time PIN isn't on, the command stops
   and explains: turning it on lets people use email codes on those apps too. Add
   `--add-one-time-pin` once that's fine.
3. **Deploy:**

   ```bash
   npm run deploy -- --env-file ~/.config/cloudflare/client.env
   ```

   - It refuses to deploy unless the Access app protects the Worker, with no rule that lets
     everyone in. It also refuses when another Access app on one of the guide's addresses lets
     people in without the list. Cloudflare checks apps for a hostname or path first, so such an
     app would override the guide's own.
   - It runs `npm run check`, which builds the guide, then `wrangler deploy`. The kit runs a
     fixed `wrangler` version through `npx`, so the guide doesn't have to install it.
   - It waits for the deploy to reach Cloudflare's network, then asks every address of the guide
     for a page several times without signing in. Every answer must send the visitor to
     Cloudflare Access sign-in, or refuse. Right after a change, different Cloudflare locations
     can answer differently, so one good answer isn't enough.
4. **Open the guide in a private window** and sign in with an address on the list.

### Who can read the guide

```bash
npm run access -- list                        # readers, and who has signed in
npm run access -- add bo@client.com           # let someone in
npm run access -- remove bo@client.com        # take them out
```

Add `--env-file …` to each. `remove` also signs the person out at once and frees their seat.
Without that, they'd keep reading until their session ends (24 hours).

### A custom domain

To publish on the client's domain, the domain must be on the same Cloudflare account. Add it
to `wrangler.jsonc`:

```jsonc
"routes": [{ "pattern": "guide.client.com", "custom_domain": true }]
```

Then deploy again. The Access app already covers it, and `deploy` checks it too. To keep only
the custom domain, set `"workers_dev": false`.

### When the privacy check fails

If an address shows the guide without sign-in, `deploy`:
- turns off the `workers.dev` address and previews at once
- lists any custom domain or route that's still public: remove it under the Worker's
  **Settings › Domains & Routes** in the dashboard

The usual cause is another Access app in Zero Trust that lets the address through: one for
that hostname or path, or one with a bypass or "everyone" rule. Fix it, then deploy again.
`npm run deploy -- verify` runs the check alone and changes nothing.

The check asks from the developer's machine, so it reaches only the Cloudflare locations near
them. The main protection is the Access app on the Worker, and the checks `deploy` makes before
deploying. The check afterwards is a second line.

### Deploying from GitHub Actions

Instead of `npm run deploy` on the developer's machine, GitHub can deploy the guide each time
`main` changes. It's optional, and only for the deploy: setting up Access and changing who can
read the guide stay on the developer's machine.

1. **Set up Access first,** from the developer's machine (step 2 above), and commit the
   `wrangler.jsonc` change it makes.
2. **A token for GitHub only,** with less than the developer's: **My Profile › API Tokens ›
   Create Token**:
   - start from the **Edit Cloudflare Workers** template
   - add **Account › Access: Apps and Policies › Read**: `deploy` checks the Access app, and
     never changes it
   - under **Account Resources**, include only this account
3. **The workflow:** copy `kit/templates/deploy.yml` to `.github/workflows/deploy.yml`.
4. **The secrets:** in the repo's **Settings › Secrets and variables › Actions**, add two
   repository secrets, `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Where GitHub offers
   environments (public repos, or paid plans), put them in an environment `cloudflare` allowed
   only on `main` instead, and uncomment `environment: cloudflare` in the workflow.
5. **Push to `main`,** or run the workflow by hand under **Actions › Deploy**. The run's log
   shows `deploy`'s own output: the check, the deploy, and the privacy check of every address.

**The token can change every Worker on the account.** Cloudflare can't limit a token to one
Worker. Anyone who can push a workflow to the guide's repo can use the token, so they could
change any Worker on the account, the client's website included if it runs there. When the
website's Workers share the account, deploy from the developer's machine, or keep the guide on
an account of its own.

The privacy check runs from GitHub's servers, so it reaches the Cloudflare locations near them.
If it fails, the run fails and the `workers.dev` address is turned off, as on the developer's
machine.

### Taking a guide down

1. Free the readers' seats first, while the kit can still find them:
   `npm run access -- remove` with every reader but one. The last one's seat is freed on the
   **Users** page in Zero Trust.
2. Delete the Worker: **Workers & Pages ›** the Worker **› Settings › Delete**.
3. Delete the Access app and its policy in Zero Trust, under **Access**: **Applications**, then
   **Policies**.

## Another host

Any static host can serve `dist/`. Put access control in front of it, and check from a private
window that the guide asks for sign-in. `npm run access` and `npm run deploy` only work with
Cloudflare.

## Before any publish

- `npm run check` passes.
- The developer has read the guide.
- If the host needs a list of who may read the guide, it lives with the host (for example in
  Cloudflare Access), never in this repo.
