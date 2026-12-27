# vintrax-site

Daily backup of **vintrax.info** (public; no keys, passwords or private files are copied). Every night a GitHub Action copies the site from
InfinityFree over FTP into `site/` and commits whatever changed, so every earlier version of every
file stays in the history.

## Setup (once)

Add InfinityFree's FTP password as a repository secret:

1. Repository **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
2. Name: `FTP_PASSWORD`. Value: the password shown (hidden) on InfinityFree's
   *Accounts → if0_42745229 → FTP Details* page.
3. **Actions** tab → *Backup vintrax.info* → **Run workflow** to make the first copy now.

## What is left out

- `api/subscribe-config.php` (the Brevo API key)
- `api/private/` (caches, logs, the status page's state)
- `*.bak*` copies and `*.log` files

## Restoring a file

Open the file under `site/`, click **History**, pick a version, then **Raw** → save it, and upload it
to the same path under `htdocs/` in InfinityFree's file manager. `site/` matches `htdocs/` one to one.

The whole site can also be put back on any host by uploading `site/` as the web root (plus your own
`api/subscribe-config.php`).
