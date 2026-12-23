# Putting Learning Engine online

Everything runs on one Linux server with Docker: both websites, the API, the course builder, MongoDB, Redis and a daily backup. HTTPS certificates are fetched and renewed automatically.

## What you need

- **A server** with Ubuntu or Debian, at least 2 CPU cores and 4 GB of memory, and [Docker Engine with the Compose plugin](https://docs.docker.com/engine/install/).
- **Ports 80 and 443 open**, and nothing else using them. No other port needs to be open except the one you use for SSH.
- **Two addresses** on a domain you own, such as `learn.example.com` for learners and `studio.example.com` for the dashboard. Give each a DNS **A record** with the server's IPv4 address. Skip AAAA (IPv6) records: Docker can hide IPv6 visitors behind one address, and they would then share one rate limit.
- **A YouTube Data API key.**
- **An AI model the server can reach** (see below).
- **An email provider**, so learners can reset a forgotten password (see [Email](#email)). You can add it later.

### Two things that differ from your own computer

**The AI.** Ollama needs a graphics card, which ordinary servers don't have. Either use a hosted model (`OPENAI_API_KEY` in `deploy/.env`), or keep building courses on your own computer and move them with a backup, as described under [Moving your existing courses](#moving-your-existing-courses).

**Captions.** YouTube often refuses caption requests that come from server addresses. If builds fail with "Couldn't read the captions", add a Supadata key and set `TRANSCRIPT_PROVIDERS=youtube,supadata`, or build at home and move the course.

## First start

On the server:

```bash
git clone <your repository address> learning-engine
cd learning-engine
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
nano deploy/.env          # fill it in; every line is explained there
docker compose -f deploy/compose.yml up -d --build --wait
```

The first build takes a few minutes. Then create the admin from `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (at least 12 characters):

```bash
docker compose -f deploy/compose.yml exec api node dist/scripts/seedAdmin.js
```

Delete the password from `deploy/.env` afterwards and run the `up` command again. Open the dashboard's address and sign in.

## Everyday commands

Run these in the `learning-engine` folder.

| What | Command |
|---|---|
| Is everything running? | `docker compose -f deploy/compose.yml ps` |
| Read the logs | `docker compose -f deploy/compose.yml logs -f api worker` |
| Update to the newest code | `git pull && docker compose -f deploy/compose.yml up -d --build --wait` |
| Apply a changed `deploy/.env` | `docker compose -f deploy/compose.yml up -d` |
| Stop (data is kept) | `docker compose -f deploy/compose.yml down` |

**Never add `-v` to `down`**: it deletes the database.

Back up before an update. An update during a course build is safe: the build carries on from its last finished step.

## Email

Learners get an email to confirm their address, to reset a forgotten password, and when their password changes or someone asks to change their address.

1. Sign up with an email provider that offers SMTP (Resend, Postmark, Amazon SES, Brevo and others).
2. Verify your domain there. The provider gives you a few DNS records (SPF, DKIM); without them the emails land in spam.
3. Fill in the `SMTP_…` lines and `MAIL_FROM` in `deploy/.env`, then run `docker compose -f deploy/compose.yml up -d`.
4. Create a learner account with your own address and check that the email arrives.

Port 587 or 465 both work; many servers block port 25. An email that can't be sent shows up as "Email not sent" in `logs api`, with the reason. Turn off link tracking at the provider: the links are private and work once.

## Backups

The database is saved to `deploy/backups` once a day, and also whenever the `backup` service starts. Daily files older than `BACKUP_KEEP_DAYS` (14) are deleted, but only after a new one worked.

**These files are on the same server, so they don't help if the server is lost.** Copy them somewhere else regularly, for example from your own computer:

```bash
scp "you@your-server:learning-engine/deploy/backups/daily-*" ./learning-engine-backups/
```

They contain learners' names, email addresses and password hashes, so keep them private.

Back up right now:

```bash
docker compose -f deploy/compose.yml exec backup bash /scripts/backup.sh
```

### Restoring

This replaces **everything** in the database, including accounts. What was there is first saved as `before-restore-….archive.gz`.

```bash
docker compose -f deploy/compose.yml stop api worker
docker compose -f deploy/compose.yml exec backup bash /scripts/restore.sh <file name>
docker compose -f deploy/compose.yml up -d --wait
```

## Moving your existing courses

This copies the whole database of your own computer to the server: courses, admins and learners. It replaces what is on the server, so do it before learners sign up there.

On your computer, with the development services running:

```powershell
docker compose exec mongo mongodump --db=course-service --archive=/tmp/home.archive.gz --gzip
docker compose cp mongo:/tmp/home.archive.gz home.archive.gz
scp home.archive.gz you@your-server:learning-engine/deploy/backups/
```

Then restore `home.archive.gz` on the server as above. Your admin sign-in comes with it.

## Trying it on your own computer first

Put these in `deploy/.env` with a `JWT_SECRET`, start it as above, and open http://learn.localhost:8088 and http://studio.localhost:8088. It uses its own database, so your development data isn't touched.

```
SITE_ADDRESS=http://learn.localhost
ADMIN_ADDRESS=http://studio.localhost
HTTP_PORT=127.0.0.1:8088
HTTPS_PORT=127.0.0.1:8443
SITE_URL=http://learn.localhost:8088
```

## How it is protected

- Only the web server is reachable from outside. MongoDB and Redis have no password because they have no open port; don't add one.
- Admin sign-in and admin routes answer only on the dashboard's address.
- The API refuses to start with the example `JWT_SECRET`.
- Changing `JWT_SECRET` signs every admin out. Learners stay signed in.

## If something is wrong

| What you see | What to do |
|---|---|
| The browser warns about the certificate | The DNS record must point at this server and ports 80 and 443 must be open. `logs web` shows what the certificate service answered |
| `set SITE_ADDRESS in deploy/.env` | `deploy/.env` is missing or not filled in |
| `api` keeps restarting | `logs api` names the setting that is wrong |
| Learners can't stay signed in | The site must be opened over `https://`; the session cookie isn't sent over plain HTTP |
| "This site can't send email yet" | Fill in the email settings, see [Email](#email) |
| Emails don't arrive | Look for "Email not sent" in `logs api`, and check the domain at your email provider |
| A build waits and never starts | `ps` should show `worker` running; read `logs worker` |

Problems with a course build itself are covered in the [README](../README.md#when-things-go-wrong).
