# HRMS database on Oracle Cloud Always Free

Runs the HRMS MySQL database in Docker on one always-on Oracle Cloud server. The app stays on
Vercel and connects over the internet with verified TLS. Replaces Aiven.

Tested end to end on 22 December 2026 against a local copy of this exact setup: plaintext
connections refused, the app's own migration runner connected with `DB_SSL_MODE=VERIFY_CA`, a
certificate from an unrelated CA rejected, a dump imported as the non-root app user, and
`backup.sh` produced a complete backup.

**Order matters:** get your data out of Aiven (step 1) before anything else. A new server starts
empty.

---

## Two Oracle Always Free facts to know first

- **Idle reclamation.** Oracle may reclaim Always Free compute instances it considers idle (very
  low CPU, network and memory use over a week). A quiet database can look idle. Upgrading the
  account to **Pay As You Go** removes this risk while you still pay nothing as long as you stay
  within the Always Free limits. Check Oracle's current Always Free terms and do this.
- **Ampere capacity.** The free Ampere A1 shape is often "out of capacity" in busy regions. If
  creating the instance fails with that error, try another availability domain or try again later.

---

## 1. Get the data out of Aiven

Power the Aiven service on (developer-1, one month is enough), then from any machine with Docker:

```bash
docker run --rm -it -v "$PWD:/backup" mysql:8.4 sh -c \
  "mysqldump --host=AIVEN_HOST --port=AIVEN_PORT --user=avnadmin -p --ssl-mode=REQUIRED \
   --single-transaction --routines --triggers --set-gtid-purged=OFF --no-tablespaces \
   AIVEN_DB_NAME > /backup/aiven-export.sql"
tail -1 aiven-export.sql    # must say: -- Dump completed on ...
```

If the last line is not `Dump completed`, the dump stopped early. Do not cancel Aiven until you
have a complete one.

## 2. Create the server

In the Oracle Cloud console, **Compute → Instances → Create instance**:

- Image: **Ubuntu 24.04** (or 22.04)
- Shape: **Ampere → VM.Standard.A1.Flex**, 2 OCPU and 12 GB memory (within Always Free)
- Networking: public subnet, **assign a public IPv4 address**
- Upload or generate an SSH key, and keep the private key safe

Then make the IP permanent: **Networking → IP management → Reserved public IPs**, reserve one, and
attach it to the instance. If the IP ever changes, the app loses the database and the certificate
must be reissued.

## 3. Open the MySQL port

Two places, and both are required:

**a. Oracle's network.** On the instance's subnet, **Security List → Add Ingress Rule**: source
`0.0.0.0/0`, TCP, destination port `3306`. Vercel connects from changing addresses, so the port
cannot be limited to one IP. TLS and a strong password are what protect it.

**b. The server's own firewall.** Oracle's Ubuntu images ship iptables rules that block everything
except SSH. Without this step the port stays closed even after (a):

```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 3306 -j ACCEPT
sudo netfilter-persistent save
```

## 4. Install Docker and copy this folder

```bash
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2
sudo usermod -aG docker ubuntu && newgrp docker
```

Copy this `deploy/oracle-mysql` folder to `/home/ubuntu/hrms-mysql` on the server (for example with
`scp -r`).

## 5. Configure, issue certificates, start

```bash
cd ~/hrms-mysql
cp .env.example .env
nano .env                       # set two long random passwords: openssl rand -base64 33
chmod 600 .env
./make-certs.sh YOUR_RESERVED_PUBLIC_IP
docker compose up -d
docker compose ps               # wait until it shows (healthy)
```

`make-certs.sh` creates your own certificate authority (`certs/ca.pem`) and a server certificate
for your IP. The app trusts only certificates signed by that CA.

## 6. Load the Aiven data

Copy `aiven-export.sql` to the server, then:

```bash
set -a; . ./.env; set +a
docker exec -i -e MYSQL_PWD="$MYSQL_PASSWORD" hrms-mysql \
  mysql -u"$MYSQL_USER" --ssl-mode=REQUIRED "$MYSQL_DATABASE" < aiven-export.sql
docker exec -e MYSQL_PWD="$MYSQL_PASSWORD" hrms-mysql \
  mysql -u"$MYSQL_USER" --ssl-mode=REQUIRED -N -e "SELECT COUNT(*) FROM $MYSQL_DATABASE.employees"
```

The count should match the number of people in the HRMS. Then delete `aiven-export.sql` from the
server and from wherever else you copied it: it holds every employee's records.

**Starting fresh instead** (no Aiven data): skip this step. The schema is created in step 7 by
`npm run db:migrate`, and employees are added again through the app.

## 7. Point the app at the new server

From the repo's `server/` folder, apply any migrations the export doesn't have yet:

```bash
DB_HOST=YOUR_IP DB_PORT=3306 DB_NAME=falchion_hrms DB_USER=hrms_app DB_PASSWORD='...' \
DB_SSL_MODE=VERIFY_CA DB_SSL_CA="$(cat path/to/certs/ca.pem)" npm run db:migrate
```

Then in **Vercel → Project → Settings → Environment Variables** (Production):

| Variable | Value |
|---|---|
| `DB_HOST` | your reserved public IP |
| `DB_PORT` | `3306` |
| `DB_NAME` | `falchion_hrms` |
| `DB_USER` | `hrms_app` |
| `DB_PASSWORD` | the `MYSQL_PASSWORD` from `.env` |
| `DB_SSL_MODE` | `VERIFY_CA` |
| `DB_SSL_CA` | the full contents of `certs/ca.pem`, including the BEGIN/END lines |

Keep `DB_CONNECTION_LIMIT=2` and `DB_MAX_IDLE=1`. Redeploy, then open
`https://YOUR-SITE/api/health/ready`: it must report `"database": "ok"`. Then sign in once
yourself.

## 8. Backups: now your job

Aiven did this for you before; nothing does it now unless you set it up.

```bash
chmod +x backup.sh && ./backup.sh        # run once by hand first
crontab -e
# add:  30 20 * * * /home/ubuntu/hrms-mysql/backup.sh >> /home/ubuntu/hrms-mysql/backup.log 2>&1
```

That runs at 02:00 IST every night and keeps 14 days in `backups/`. It refuses to count a dump
that did not finish.

**Copy backups off the server.** A backup on the same disk is lost with the disk. At minimum,
download the latest file weekly (`scp ubuntu@IP:hrms-mysql/backups/<latest> .`). Oracle Object
Storage's free tier is a better home if you want to automate it.

**Test a restore** once a month into the local Docker database. A backup that has never been
restored is a hope, not a backup.

## Keeping it healthy

- `docker compose ps` should say `healthy`. The container restarts by itself after a reboot.
- `sudo apt-get update && sudo apt-get upgrade` monthly for security patches.
- The server certificate is valid for 825 days. Note the expiry date
  (`openssl x509 -in certs/server-cert.pem -noout -enddate`) and reissue it before then.
- Move `certs/ca-key.pem` off the server once set up. It's only needed to issue new certificates.
