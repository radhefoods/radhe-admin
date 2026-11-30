# Configuration, performance and deployment

## Environment variables

Read in `src/config/env.ts` (and `NEXT_PUBLIC_API_URL` once more in `src/proxy.ts` for the content security policy). Both are public and are **fixed when the panel is built**: changing one needs a new build, on every platform. The panel has no secrets.

| Variable               | Meaning                                              | Default (development)   | Production                  |
| ---------------------- | ---------------------------------------------------- | ----------------------- | --------------------------- |
| `NEXT_PUBLIC_API_URL`  | The API, without a trailing slash and without `/v1`  | `http://localhost:3000` | `https://api.radhefoods.de` |
| `NEXT_PUBLIC_SHOP_URL` | The customer shop, for "open in the shop" links      | `http://localhost:3001` | The address of the shop, as set in Hostinger today |

`.env.example` is the template; copy it to `.env.local`. `NODE_ENV` is read in `src/proxy.ts` only to loosen the policy for the development tools. One more variable exists for the build alone: `BUILD_OUTPUT=standalone`, set only by the workflow that deploys to Oracle Cloud (below).

The mock API has its own switches (`MOCK_API_PORT`, `MOCK_DELAY_MS`, `MOCK_STRIPE`, `MOCK_WHATSAPP`, `MOCK_TRUSTPILOT`), see [mock API](../development/mock-api.md).

## Build configuration

| File                  | What it sets                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| `next.config.ts`      | `reactStrictMode`, no `X-Powered-By`, `typedRoutes`, the security headers for every path, a cache rule for `/brand/*` (a day, then a week of stale-while-revalidate), and `output: "standalone"` when `BUILD_OUTPUT=standalone`. |
| `src/proxy.ts`        | The content security policy with a nonce per request.                                             |
| `vercel.json`         | Read by Vercel only: the framework, the region (Frankfurt), and which branches Vercel must not build. |
| `.github/workflows/`  | The checks, and the deployment to Oracle Cloud.                                                   |
| `deploy/oracle/`      | What the Oracle Cloud server needs: the setup script, the service, the Nginx site, the release script. |
| `.gitattributes`      | Unix line ends for the files a server reads, on every checkout.                                   |
| `tsconfig.json`       | Strict TypeScript, the alias `@/` for `src/`.                                                     |
| `eslint.config.mjs`, `.prettierignore`, `postcss.config.mjs` | Lint, format, Tailwind.                                    |
| `vitest.config.mts`, `playwright.config.ts` | Tests ([testing](../development/testing.md)).                               |

## Scripts

The production build is made with webpack, not with Turbopack, which Next.js 16 uses by default. On Hostinger a Turbopack build of this panel fails: Turbopack hands the stylesheet to a helper process over a local port, and the build stops at `src/app/globals.css` with `TurbopackInternalError … node process exited before we could connect to it` (seen on 30 November 2026). Hostinger's article on this error says that Next.js 16.3.3 and newer has to be built with webpack on its servers (https://www.hostinger.com/support/?p=21144). `--webpack` is the documented way out (`node_modules/next/dist/docs/01-app/02-guides/upgrading/version-16.md`, "Opting out of Turbopack"). It is in the `build` script, so Hostinger, Vercel and the workflow for Oracle Cloud all make the same build. Development (`npm run dev`) stays on Turbopack.

| Script                                   | What it does                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------- |
| `npm run dev`                            | The panel in development on port 3002.                                      |
| `npm run dev:mock`                       | The mock admin API on port 3000.                                            |
| `npm run build`, `npm run start`         | The production build (`next build --webpack`, see below) and its server (port 3002). |
| `npm run typecheck`                      | `next typegen` and `tsc --noEmit`. Not while `npm run dev` runs; use `npx tsc --noEmit` then. |
| `npm run lint`                           | ESLint.                                                                     |
| `npm run format`, `npm run format:check` | Prettier.                                                                   |
| `npm test`, `npm run test:watch`         | Vitest.                                                                     |
| `npm run test:e2e`                       | Playwright against the mock API.                                            |
| `npm run check`                          | Types, lint, format and tests in one go.                                    |
| `node scripts/shoot.mjs <name> <path>`   | A screenshot of a page of the running panel.                                |

## Performance

What the code does, not targets:

- Pictures of products, categories and banners come from the API as ready-made WebP variants under immutable addresses and are shown with a plain `<img>`; the Next.js image optimizer is not used.
- The font (Inter) is bundled through `src/app/fonts.ts`; no font is loaded from another host.
- Reads are cached for 20 seconds and cancelled when a filter changes; search fields are debounced ([state and data](state-and-data.md)).
- Lists ask for one page at a time; the API sets the limits.
- Charts are drawn as SVG by the panel's own components (`src/components/data/charts.tsx`); no chart library is shipped.
- Logo files under `/brand` are cached by the browser for a day.
- Page shells are rendered per request because of the nonce, so there is no static page cache; the shells are small and all data loads in the browser.

---

# Deployment

The panel is a standard Next.js application that needs a Node.js server (a static export is not possible: the content security policy needs a fresh nonce per request). It runs on three platforms from **one codebase**.

> **State on 29 November 2026.** Hostinger is live. The files for Vercel and Oracle Cloud are in the repository and were checked for syntax; **neither platform has been deployed to yet**, and the workflows have never run. The two production branches exist on GitHub. The steps marked "by hand" below are the owner's: nothing in a dashboard, on the server or in DNS was changed.

## 1. Branches and platforms

| Branch              | Platform     | Role                                   | Deployed by                                              |
| ------------------- | ------------ | -------------------------------------- | -------------------------------------------------------- |
| `main`              | Hostinger    | **Primary production**, default branch | Hostinger's Git integration: every push to `main`        |
| `production/vercel` | Vercel       | Alternative                            | Vercel's Git integration: every push to this branch      |
| `production/oracle` | Oracle Cloud | Alternative, self-hosted               | GitHub Actions (`deploy-oracle.yml`): every push to this branch |

`main` is where all work happens and what customers of the panel (the team) use at `admin.radhefoods.de`. The other two are standbys: they are built from the same commits, talk to the same API, and are reached under host names of their own.

### How the three stay apart

**The production branches never carry a commit of their own.** They are pointers that are moved forward to a commit of `main` (a fast-forward). Everything a platform needs is in `main`, in files only that platform reads:

| Platform     | Reads                                                                                  | Ignores                          |
| ------------ | -------------------------------------------------------------------------------------- | -------------------------------- |
| Hostinger    | `package.json` (`npm run build`), `next.config.ts`                                     | `vercel.json`, `.github/`, `deploy/` |
| Vercel       | `vercel.json`, `package.json`, `next.config.ts`                                        | `.github/`, `deploy/`            |
| Oracle Cloud | `.github/workflows/deploy-oracle.yml`, `deploy/oracle/`, `next.config.ts` with `BUILD_OUTPUT=standalone` | `vercel.json`                    |

This is why there are no merge conflicts between the branches and no work done twice: there is nothing to merge. Environment variables are not in Git at all; each platform holds its own (section 2). If a platform ever needs a setting that would harm another one, it goes behind an environment variable (as `BUILD_OUTPUT` does), not into a commit on its branch.

Three things keep a platform from building what is not its own:

- Hostinger builds the one branch chosen in hPanel (`main`).
- `vercel.json` switches Vercel's automatic deployments off for `main` and `production/oracle` (`git.deploymentEnabled`). Other branches (a feature branch) still get a preview from Vercel.
- `deploy-oracle.yml` runs only for pushes to `production/oracle`.

## 2. Environment variables per platform

The same two values everywhere, because all three talk to the same API and link to the same shop. Take them from Hostinger, where the live panel has them.

| Platform     | Where they are set                                                                        | When they take effect |
| ------------ | ----------------------------------------------------------------------------------------- | --------------------- |
| Hostinger    | hPanel > the web app > **Environment variables** (they persist across deployments and are given to the build) | Saving redeploys |
| Vercel       | Project > Settings > **Environment Variables**, for the Production environment             | The next deployment   |
| Oracle Cloud | GitHub > Settings > Secrets and variables > Actions > **Variables** (repository level): `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SHOP_URL` | The next run of the workflow |

They are public values (they end up in the JavaScript every browser downloads), so GitHub *variables* are the right place, not secrets. The server on Oracle Cloud holds none of them: they are inside the build it receives.

**Secrets.** The panel has none. The only secrets of the whole setup belong to the Oracle deployment and live in the GitHub environment `oracle`: the SSH key GitHub deploys with, the address and account of the server, and the server's host key (section 5.4). Never put any of them into a file of the repository, which is public.

## 3. Hostinger (`main`, primary)

Hostinger's managed Node.js web app ([creating an app](https://docs.hostinger.com/node.js/creating-an-app), [environment variables](https://docs.hostinger.com/node.js/environment-variables)) builds and runs the panel. Its settings are in hPanel, not in the repository. What the repository needs them to be:

| Setting in hPanel   | Value                                                                 |
| ------------------- | --------------------------------------------------------------------- |
| Source              | The GitHub repository, branch **`main`**, auto-deployment on          |
| Framework           | Next.js (Hostinger runs it in server mode and starts it itself; its "entry file" setting does not apply to Next.js) |
| Node.js version     | 24 (`.nvmrc`, `engines`)                                              |
| Build command       | `npm run build` (which runs `next build --webpack`; a Turbopack build fails on Hostinger, see Scripts) |
| Environment variables | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SHOP_URL`                       |
| Domain              | `admin.radhefoods.de`                                                 |

These values were not read from hPanel while this was written: **compare them with the dashboard once.** Nothing in this repository change asks for a change there.

- **Deploy:** push to `main`. Hostinger builds and restarts; requests during the restart can fail for a few seconds.
- **Logs:** the build log under Deployments, the runtime log of the app, both in the dashboard.
- **Roll back:** the dashboard keeps earlier successful deployments (Hostinger documents an instant rollback to one of the last two). For anything older, revert the commit on `main` and push.
- **Limits that matter:** dependency install and build have 15 minutes each; a request is cut after 120 seconds; the app cannot open ports of its own.

Adding `vercel.json`, `.github/` and `deploy/` to `main` changes nothing for Hostinger: it does not read them. `next.config.ts` builds exactly as before unless `BUILD_OUTPUT` is set, which Hostinger does not set.

## 4. Vercel (`production/vercel`, alternative)

Vercel needs no code of its own: it recognises Next.js. `vercel.json` sets the region (`fra1`, Frankfurt) and the branches Vercel must leave alone.

**Once, by hand:**

1. In Vercel: **Add New > Project**, import the GitHub repository. Framework preset: Next.js; leave build and output settings at their defaults.
2. Before the first deployment, add `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_SHOP_URL` for **Production** (Settings > Environment Variables). The first deployment of a new project is a production deployment whatever branch it comes from, so the variables must be there first.
3. Settings > **Environments > Production > Branch Tracking**: change the branch from `main` to `production/vercel` and save. This cannot be set in `vercel.json`.
4. Settings > Domains: add the host name of the standby (section 7) and create the CNAME record Vercel shows for it. Vercel issues the certificate.
5. In `radhe-api`: add `https://<that host>` to `CORS_ORIGINS` (section 7).

- **Deploy:** `git push origin main:production/vercel`.
- **Node.js:** Vercel takes the version from `engines` in `package.json`. `>=24` is an open range, so Vercel uses its newest line (26 at the time of writing), while Hostinger and Oracle Cloud run 24. To pin all three to one line, change `engines` to `24.x`; this was left as it is because Hostinger builds from the same file.
- **Logs:** the build log and the runtime logs of the deployment in the Vercel dashboard.
- **Roll back:** Deployments > an earlier production deployment > **Instant Rollback** (or "Promote"). To move the branch back as well: `git push --force-with-lease origin <older commit>:production/vercel` (the one case where a force push to this branch is right).
- **Previews:** a push to any branch other than `main` and `production/oracle` gets a preview on a `*.vercel.app` address. Such an address is outside `radhefoods.de`, so the session cookies of the API do not reach it: a preview shows the sign-in page and cannot sign in against the live API. Switch previews off in `vercel.json` if they are not wanted.

## 5. Oracle Cloud (`production/oracle`, self-hosted)

### 5.1 The design, and why

```
GitHub Actions                               the server
┌────────────────────────────┐   scp/ssh    ┌───────────────────────────────────────────┐
│ checks → build (standalone)│ ───────────► │ /opt/radhe-admin/releases/<id>            │
│ → upload, "release activate"│              │   current → the live release              │
└────────────────────────────┘              │ systemd: radhe-admin (node server.js,     │
                                            │          127.0.0.1:3002)                  │
            browser ── https ──► Nginx :443 ─┘ certificate: Let's Encrypt (certbot)      │
                                            └───────────────────────────────────────────┘
```

| Question                 | Choice                                   | Why |
| ------------------------ | ---------------------------------------- | --- |
| Where is it built?       | On GitHub's machine, not on the server   | A Next.js build needs far more memory and CPU than serving does; a small instance stays small, and a failed build never touches the server. |
| What is shipped?         | The `standalone` output of Next.js (`server.js` with only the dependencies it needs, a small part of `node_modules`), plus `public/` and `.next/static` | No `npm install` on the server, no build tools there. The panel has no native dependency, so the same build runs on an Intel or an Arm instance. |
| What runs it?            | **systemd**                              | It is on every Linux server already: start at boot, restart after a crash, limits on memory, the journal for logs, and sandboxing, without one more program to install and keep current. |
| Why not PM2?             |                                          | It does the same as systemd for one process and adds a global npm dependency and a second place where the process list is kept. Its strength, several Node.js processes with a rolling reload, is not needed: a restart takes a few seconds and the panel has a handful of users. |
| Why not Docker?          |                                          | It would add a daemon, a registry to push images to, and image updates to look after, for one process without native dependencies. Worth it when the server runs many services that way already; then build an image from the same standalone output. |
| What is in front?        | **Nginx** as a reverse proxy             | It holds the certificate and the ports 80 and 443, so Node.js runs without privileges on the loopback. It adds no headers: the panel sets its own, the same on all three platforms. |
| HTTPS                    | Let's Encrypt with **certbot**           | Free, renews by itself, and certbot edits the Nginx site for the certificate and the redirect from http. |
| How is a release switched? | A folder per release and a link `current`; the new release is started on a spare port and asked for a page **before** the switch; the service is restarted; if it does not answer, the script goes back to the release before | A broken build never becomes the live one, and going back is one command. |

Files: `deploy/oracle/setup-server.sh`, `radhe-admin.service`, `nginx-site.conf`, `release.sh`, and `.github/workflows/deploy-oracle.yml`.

### 5.2 What the server needs

Ubuntu or Oracle Linux, Node.js 24, about 512 MB of memory for the panel (the service is limited to that; it renders page shells only), a public IP address, and a host name under `radhefoods.de` (section 7). The script does not replace an existing Node.js of another version: it stops and says so, because another program may depend on it.

### 5.3 Setting the server up (once, by hand)

1. **A deploy key.** On your computer: `ssh-keygen -t ed25519 -C radhe-admin-deploy -f radhe-admin-deploy` (no passphrase: GitHub Actions cannot type one). `radhe-admin-deploy.pub` goes to the server in step 3; the private file goes into a GitHub secret in 5.4 and is then deleted from the computer.
2. **Copy the folder to the server:** `scp -r deploy/oracle <you>@<server>:/tmp/radhe-admin-setup`
3. **Run the script** on the server:

   ```bash
   cd /tmp/radhe-admin-setup
   sudo bash setup-server.sh --host <oracle-host> --deploy-key-file radhe-admin-deploy.pub --install-node
   ```

   Leave `--install-node` out when Node.js 24 is installed already. The script installs Nginx and certbot, creates the account `radhe` (key only, no password) and `/opt/radhe-admin`, installs the service, the release script and a sudo rule that lets `radhe` restart that one service, adds the Nginx site for the host, and opens the ports 80 and 443 in the firewall of the machine. It touches no other site of the server and can be run again. At the end it prints the steps below with your values.
4. **Oracle Cloud console:** in the security list (or network security group) of the instance, allow TCP 80 and 443 from `0.0.0.0/0`. Port 22 must be reachable for GitHub's runners, whose addresses change; the protection is the key (see 5.6). Give the instance a **reserved public IP**, so that the address survives a restart.
5. **DNS:** an A record for `<oracle-host>` to that IP (section 7).
6. **The certificate**, once the name resolves: `sudo certbot --nginx -d <oracle-host> --agree-tos --redirect -m <your email> -n`
7. **The API:** add `https://<oracle-host>` to `CORS_ORIGINS` in `radhe-api`.

### 5.4 GitHub settings (once, by hand)

Settings of the repository on GitHub:

| Where                                            | Name                   | Value |
| ------------------------------------------------ | ---------------------- | ----- |
| Secrets and variables > Actions > **Variables**  | `NEXT_PUBLIC_API_URL`  | As in Hostinger |
|                                                  | `NEXT_PUBLIC_SHOP_URL` | As in Hostinger |
| Environments > **`oracle`** > variable           | `ORACLE_ADMIN_URL`     | `https://<oracle-host>` (asked for after a deployment, from outside) |
| Environments > `oracle` > secrets                | `ORACLE_HOST`          | The public address of the server |
|                                                  | `ORACLE_USER`          | `radhe` |
|                                                  | `ORACLE_SSH_KEY`       | The private deploy key, the whole file |
|                                                  | `ORACLE_KNOWN_HOSTS`   | The host key of the server, as `setup-server.sh` prints it (with the address filled in). The deployment refuses a server whose key is not this one |
|                                                  | `ORACLE_SSH_PORT`      | Only when SSH is not on 22 |

Recommended on the environment `oracle`: **Deployment branches: selected branches**, with `production/oracle` as the only one, so that no other branch can read these secrets; and, if a second look is wanted before every deployment, a required reviewer.

### 5.5 Deploying, and looking after it

- **Deploy:** `git push origin main:production/oracle`. The workflow runs the checks, builds, uploads, and the server switches. The run in the Actions tab says which step failed.
- **Deploy again without a new commit:** Actions > "Deploy to Oracle Cloud" > Run workflow, on the branch `production/oracle`.

On the server:

| What                     | Command |
| ------------------------ | ------- |
| Is it running?           | `systemctl status radhe-admin` |
| The output of the panel  | `journalctl -u radhe-admin -f` (since a time: `--since "1 hour ago"`) |
| Requests and proxy errors | `/var/log/nginx/radhe-admin.access.log`, `radhe-admin.error.log` (rotated by the system) |
| Releases on the server   | `sudo -u radhe /opt/radhe-admin/bin/release list` |
| Go back one release      | `sudo -u radhe /opt/radhe-admin/bin/release rollback` (or `rollback <id>`) |
| Restart                  | `sudo systemctl restart radhe-admin` |
| The certificate          | `sudo certbot certificates`; the renewal timer: `systemctl list-timers \| grep certbot` |

**Recovery by itself:** systemd starts the panel at boot and again three seconds after it stops for any reason; after ten failed starts in five minutes it gives up and shows the service as failed. The server keeps the five newest releases.

**Monitoring.** The journal and the Nginx logs are on the server; nothing is sent anywhere. What is worth adding from outside is one check that asks `https://<oracle-host>/sign-in` every few minutes and sends an email when it fails (any uptime service does this; none is set up). A hung process that still holds its port is the one case systemd does not notice.

### 5.6 Security of the server

- **Two firewalls.** Oracle Cloud's security list (console) and the firewall of the machine both have to allow a port. Open 80, 443 and SSH, nothing else. On Oracle's Ubuntu images do not use `ufw` (Oracle warns that it can cut the instance off from its boot volume); the script adds iptables rules and saves them. On Oracle Linux it uses firewalld.
- **SSH:** keys only (`PasswordAuthentication no` in `sshd_config`, the default of Oracle's images), no root login. The deploy key is restricted in `authorized_keys`: no terminal, no forwarding. If only people with fixed addresses need SSH besides GitHub, that cannot be narrowed by address (GitHub's runners come from many); `fail2ban` in front of SSH is a reasonable extra.
- **The process** runs as the unprivileged account `radhe`, listens on `127.0.0.1` only, cannot gain privileges (`NoNewPrivileges`, which also keeps it from using the sudo rule), cannot write to `/usr` or `/etc`, sees no home folders, and is limited to 512 MB and 128 tasks.
- **The deployment** pins the host key of the server, keeps the SSH key out of the job that installs and builds, and can only upload a file and call `/opt/radhe-admin/bin/release`, which is owned by root.
- **Updates:** keep the automatic security updates of the distribution on (`unattended-upgrades` on Ubuntu, `dnf-automatic` on Oracle Linux), and update Node.js 24 with the system packages. The script does not change the update policy of the server.
- **The panel itself** answers with the same headers as everywhere: `Strict-Transport-Security`, the content security policy with a nonce, `X-Frame-Options: DENY`, `X-Robots-Tag: noindex` ([headers and CSP](../security/headers-and-csp.md)).

### 5.7 Resources

The service is small: one Node.js process, limited to 512 MB (`MemoryMax`) with pressure from 384 MB (`MemoryHigh`). Raise both in `/etc/systemd/system/radhe-admin.service` (then `systemctl daemon-reload` and restart) if the journal shows the limit reached. Static files are served by the Node.js process with the cache headers Next.js sets; Nginx keeps connections to it open. A second process or a cache in Nginx is not needed for an internal tool; add them when the load says so.

## 6. GitHub CI/CD

| Workflow                 | Runs on                                      | Does |
| ------------------------ | -------------------------------------------- | ---- |
| `ci.yml` ("Checks")      | Every push to `main`, every pull request, and as the first job of the Oracle deployment | `npm ci`, types, lint, format, the Vitest suite. Deploys nothing, needs no secret. |
| `deploy-oracle.yml`      | Every push to `production/oracle`; by hand   | Checks, then builds the standalone release, then uploads it and lets the server switch. |

- Hostinger and Vercel deploy through their own Git integrations, not through GitHub Actions. **Hostinger does not wait for the checks:** a push to `main` is live a few minutes later whether the checks pass or not. Run `npm run check` before pushing, and treat a red "Checks" run on `main` as urgent.
- The browser tests (Playwright) are not part of the checks: they need the built panel and the mock API and take long. Run them by hand ([testing](../development/testing.md)).
- The workflows use GitHub's own actions only (`checkout`, `setup-node`, `upload-artifact`, `download-artifact`), named by their major version.

## 7. Domains, DNS and TLS

**Nothing here was changed.** `admin.radhefoods.de` points at Hostinger and stays there.

The session of the panel is the API's cookies: `httpOnly`, `SameSite=Lax`, under `COOKIE_DOMAIN` (`.radhefoods.de`). Two things follow for every place the panel runs:

1. **Its host name must be under `radhefoods.de`.** On another domain (a `*.vercel.app` address, the bare IP of the server) the browser does not send the cookies, and nobody can sign in.
2. **Its origin must be in `CORS_ORIGINS` of `radhe-api`**, or every request is refused (`ORIGIN_NOT_ALLOWED`).

| Platform     | Host name                                   | DNS record                                         | Certificate |
| ------------ | ------------------------------------------- | -------------------------------------------------- | ----------- |
| Hostinger    | `admin.radhefoods.de`                       | As today                                           | Hostinger   |
| Vercel       | To be chosen, for example `admin-vercel.radhefoods.de` | CNAME to the target the Vercel dashboard shows for the project | Vercel      |
| Oracle Cloud | To be chosen, for example `admin-oracle.radhefoods.de` | A record to the reserved public IP of the server   | Let's Encrypt (certbot) |

Then `CORS_ORIGINS` of the API lists all three origins. `ADMIN_URL` of the API (the link in the email to a new admin) stays `https://admin.radhefoods.de`.

**Making a standby the primary** (Hostinger is down, or a move is decided). This changes the live domain and needs the owner's decision each time:

1. Make sure the standby runs the commit that should be live (`git push origin main:production/<platform>`), and that signing in works under its own host name.
2. Add `admin.radhefoods.de` to the standby: in Vercel under Domains; on the Oracle server by running `setup-server.sh` again is **not** enough: add the name to `server_name` in `/etc/nginx/conf.d/radhe-admin.conf` and run `sudo certbot --nginx -d admin.radhefoods.de` after step 3.
3. Change the DNS record of `admin.radhefoods.de` to the standby (the CNAME of Vercel, or the IP of the server). With a short TTL set beforehand the change is quick; otherwise it takes as long as the old TTL.
4. Nothing changes in the API: the origin is the same.

Going back is the same change in reverse.

## 8. Releasing a change

```
work on main  ──►  npm run check  ──►  git push origin main            Hostinger deploys
                                       git push origin main:production/vercel    Vercel deploys
                                       git push origin main:production/oracle    Oracle Cloud deploys
```

1. Develop and commit on `main` (or on a feature branch that is merged into `main`).
2. `npm run check`, then `git push origin main`. Hostinger deploys. Look at the "Checks" run and at the live panel.
3. When the API changes with it: deploy the API first, then the panel.
4. Bring the standbys to the same commit with the two pushes above. They can be done at once, later, or only when a standby is needed; a standby that is several commits behind is brought up to date by the same one command.

**Rules that keep this simple:**

- Never commit on `production/vercel` or `production/oracle`. If Git refuses the push as "not a fast-forward", somebody did; find that commit, bring what it changes into `main`, and reset the branch to `main` (`git push --force-with-lease origin main:production/<platform>`).
- A fix for one platform is a change to that platform's files on `main`, released like any other change.
- To keep the two branches from being changed by accident, add a ruleset on GitHub for `production/*` that blocks force pushes and deletions (Settings > Rules). It was not added: the rollback of section 4 needs a force push, so decide which you want.

A standby that is not needed for a while costs nothing if it is left behind; before it is used, push `main` to it.

## 9. Rolling back and recovering

| Platform     | Quick way back                                             | And the branch |
| ------------ | ---------------------------------------------------------- | -------------- |
| Hostinger    | Roll back to an earlier deployment in the dashboard        | `git revert <commit>` on `main` and push, so that the next push does not bring the fault back |
| Vercel       | Instant Rollback to an earlier production deployment       | The same revert reaches it with the next `git push origin main:production/vercel` |
| Oracle Cloud | `sudo -u radhe /opt/radhe-admin/bin/release rollback` on the server | The same |

A revert on `main` is the one way back that holds on all three. If the panel is fine and the API is not, rolling the panel back does not help: check `https://api.radhefoods.de/health` first.

## 10. Troubleshooting

| Symptom | Cause | Fix |
| ------- | ----- | --- |
| The sign-in page loads, signing in fails with "The API does not accept changes from this address" | The origin is not in `CORS_ORIGINS` of the API | Add `https://<host>` there and restart the API |
| Signing in seems to work, then the panel is signed out at once | The host is not under the cookie domain of the API (a `vercel.app` address, an IP) | Use a host name under `radhefoods.de` |
| Every page is blank and the browser console names the content security policy | The build was made with a wrong or missing `NEXT_PUBLIC_API_URL` | Set the variable for the platform and build again |
| Links "open in the shop" lead to `localhost:3001` | `NEXT_PUBLIC_SHOP_URL` was missing at build time | The same |
| Vercel also builds `main` | `vercel.json` is not in the commit, or the production branch is still `main` | Section 4, step 3 |
| Vercel built the first deployment from `main` | The first deployment of a new project is always production | Set the branch, then push to `production/vercel` |
| The Oracle workflow stops at "The public addresses are set" | The two repository variables are missing | Section 5.4 |
| "Host key verification failed" in the deploy job | `ORACLE_KNOWN_HOSTS` does not match the server (wrong address, the server was rebuilt, another port: then the entry reads `[host]:port`) | Take the key again, on the server |
| "Permission denied (publickey)" | The public key is not in `/home/radhe/.ssh/authorized_keys`, or the secret holds another key | Run `setup-server.sh` again with the right public key |
| "the release … does not start" | The build does not run on the server; the script prints its output and leaves the live release alone | Read the output; most often the Node.js version of the server |
| Nginx answers 502 | The service is not running, or SELinux keeps Nginx from connecting | `systemctl status radhe-admin`; `sudo setsebool -P httpd_can_network_connect 1` |
| The site does not answer from outside, but `curl http://127.0.0.1:3002/sign-in` on the server does | A firewall: the security list of Oracle Cloud, or the one of the machine | Section 5.6 |
| certbot fails | The name does not resolve to the server yet, or port 80 is closed | DNS and the firewalls first |
| `git push origin main:production/…` is refused | The branch holds a commit `main` does not | Section 8 |
| Hostinger shows its own "503 Service Unavailable" | The build failed, or the app did not start | The build and runtime logs in the dashboard |
| The build on Hostinger stops at `globals.css` with `TurbopackInternalError … node process exited before we could connect to it with exit status: 0` | The build ran with Turbopack: the commit is older than the `--webpack` build script, or the build command in hPanel was changed to a plain `next build` | Build command `npm run build`, on a commit whose `build` script is `next build --webpack` |

## 11. Before the first real use

In `radhe-api`: the panel's address in `CORS_ORIGINS`, `COOKIE_DOMAIN` set to the parent domain shared by the panel and the API. Deploy the API before the panel when a release needs a new endpoint or field. Read the open items in [`DECISIONS.md`](../../DECISIONS.md), above all the second super admin account.
