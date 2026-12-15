# Betrieb

Zwei Wege: der **Plattform-Server** des Betreibers (gemeinsame Datenbank `pg-shared`, Host-nginx,
`docker-compose.yml`, siehe nächster Abschnitt) und der **eigenständige Betrieb** mit eigenem
Postgres (`docker-compose.standalone.yml`, ab „Voraussetzungen“; Befehle dort mit
`-f docker-compose.standalone.yml`).

## Plattform-Server (nuernberg-16gb)

Regeln stehen in `platform/ARCHITEKTUR.md` und `platform/NEUE-APP.md`. Für MyFood gelten:
Slug `myfood`, Domain `myfood.elmarhepp.de`, Portblock **3171/3172**, Verzeichnis `/var/www/myfood`,
Datenbank `myfood` in `pg-shared`, API 512 MB, Frontend 64 MB. Bilder liegen per Bind-Mount in
`/var/www/myfood/data/uploads` und sind damit in der nächtlichen `restic`-Sicherung; die Datenbank
deckt der tägliche `pg_dumpall` ab.

Einmalig auf dem Server (Passwörter nie in die Kommandozeile oder ein Log tippen):

```bash
# 1. Verzeichnis, Code
ssh elmarhepp 'git clone https://github.com/elmohuppi-stack/food-planner.git /var/www/myfood'
ssh elmarhepp 'mkdir -p /var/www/myfood/data/uploads && chown 1000:1000 /var/www/myfood/data/uploads'

# 2. Datenbank und Rolle (ohne Superuser), siehe ARCHITEKTUR 4.1
ssh elmarhepp 'DBPW=$(openssl rand -base64 24 | tr "+/" "-_"); \
  docker exec pg-shared psql -U knora -d postgres \
    -c "CREATE ROLE myfood LOGIN PASSWORD '"'"'$DBPW'"'"'" \
    -c "CREATE DATABASE myfood OWNER myfood LOCALE_PROVIDER icu ICU_LOCALE '"'"'de-DE'"'"' TEMPLATE template0" \
    -c "REVOKE CONNECT ON DATABASE myfood FROM PUBLIC" \
    -c "GRANT CONNECT ON DATABASE myfood TO myfood"; \
  install -m 600 /dev/null /var/www/myfood/.env; \
  { sed "s|^DB_PASSWORD=.*|DB_PASSWORD=$DBPW|; s|^SESSION_SECRET=.*|SESSION_SECRET=$(openssl rand -hex 32)|" \
      /var/www/myfood/.env.production.example; } > /var/www/myfood/.env'
ssh elmarhepp 'docker exec pg-shared psql -U knora -d myfood -c "CREATE EXTENSION IF NOT EXISTS amcheck"'

# 3. VITE_LEGAL_NAME und VITE_LEGAL_EMAIL in /var/www/myfood/.env eintragen (nur Name und E-Mail)
# 4. Start (die API migriert beim Start; pg_trgm legt die Migration selbst an)
ssh elmarhepp 'cd /var/www/myfood && docker compose up -d --build'
# 5. Ersten Benutzer anlegen, bevor der Vhost live geht (Passwort wird verdeckt abgefragt)
ssh -t elmarhepp 'cd /var/www/myfood && docker compose exec -it myfood-api node_modules/.bin/tsx src/cli/create-user.ts --email du@example.org --name "Name" --household "Familie"'
# 6. Vhost und Zertifikat
scp deploy/nginx-host-myfood.conf elmarhepp:/etc/nginx/sites-available/myfood.conf
ssh elmarhepp 'ln -s /etc/nginx/sites-available/myfood.conf /etc/nginx/sites-enabled/ && nginx -t && systemctl reload nginx && certbot --nginx -d myfood.elmarhepp.de'
```

Familienkonten auf einmal anlegen (statt einzeln mit `create-user`): Die Datei `apps/api/seed/familie.json` nach der Vorlage `accounts.example.json` anlegen, ohne Passwörter. Dann auf dem Server im Container laufen lassen; für jedes neue Konto wird das Passwort verdeckt abgefragt, vorhandene Konten bleiben unverändert:

```bash
scp apps/api/seed/familie.json elmarhepp:/tmp/familie.json
ssh -t elmarhepp 'cd /var/www/myfood && docker compose cp /tmp/familie.json myfood-api:/tmp/familie.json && rm -f /tmp/familie.json && docker compose exec -it myfood-api node_modules/.bin/tsx src/cli/seed-accounts.ts --file /tmp/familie.json; docker compose exec myfood-api rm -f /tmp/familie.json'
```

Danach nach jedem Update: `./deploy.sh main elmarhepp`.

Prüfen: `curl -s https://myfood.elmarhepp.de/api/v1/health/ready`, `docker ps`, `free -h`, und die
Alias-Kontrolle aus ARCHITEKTUR 6.1 (muss leer sein). Dieselbe Create-User-Zeile mit einer
vorhandenen Adresse setzt das Passwort zurück und beendet alle Sitzungen.

Rechtliches: Die App enthält keine Anschrift. Die Fußzeile verlinkt auf
`https://elmarhepp.de/impressum` und `https://elmarhepp.de/datenschutz`; die App-eigene Seite
`/datenschutz` beschreibt nur Konto, Inhalte, Browser-Speicher und die EAN-Abfrage bei Open Food Facts.

## Eigenständiger Betrieb: Überblick

Anleitung für den Betrieb mit Docker Compose: Postgres, API und Nginx mit dem Frontend.

## Voraussetzungen

- Ein Server (Homeserver, NAS, VPS) mit Docker und Docker Compose v2.
- Eine Adresse mit HTTPS. TLS macht ein vorgeschalteter Reverse Proxy (siehe unten), nicht dieser Stack.

## Erstinstallation

```bash
git clone https://github.com/elmohuppi-stack/food-planner.git myfood && cd myfood
cp .env.production.example .env.production
```

In `.env.production` setzen (Zufallswerte mit `openssl rand -hex 24` bzw. `-hex 32`):

| Variable            | Bedeutung                                                           |
| ------------------- | ------------------------------------------------------------------- |
| `POSTGRES_PASSWORD` | Passwort der Datenbank (nur intern erreichbar)                      |
| `SESSION_SECRET`    | mindestens 32 Zeichen                                               |
| `ALLOWED_ORIGINS`   | öffentliche Adresse, z. B. `https://myfood.example`                 |
| `WEB_PORT`          | lokaler Port des Nginx (Standard 8080, nur an `127.0.0.1` gebunden) |

Starten (die API wendet beim Start automatisch alle Migrationen an):

```bash
docker compose --env-file .env.production up -d --build
```

Ersten Benutzer anlegen. Das Passwort wird verdeckt abgefragt und steht nie in der Kommandozeile:

```bash
docker compose --env-file .env.production exec api node_modules/.bin/tsx src/cli/create-user.ts \
  --email du@example.org --name "Dein Name" --household "Familie"
```

Startliste mit Grundlebensmitteln laden (optional, idempotent):

```bash
docker compose --env-file .env.production exec -T api node_modules/.bin/tsx src/cli/import-foods.ts --starter
```

Es gibt kein offenes Registrierungsformular. Weitere Konten legst du auf demselben Weg an
(`--household-id` für einen bestehenden Haushalt).

## HTTPS mit Reverse Proxy

Der Stack lauscht nur auf `127.0.0.1:8080`. Beispiel mit Caddy (holt Zertifikate automatisch):

```
myfood.example {
  reverse_proxy 127.0.0.1:8080
}
```

Bei Nginx oder Traefik muss der `Host`-Header unverändert weitergegeben werden und
`X-Forwarded-Proto https` gesetzt sein. Die API prüft damit die Herkunft schreibender Anfragen
(CSRF-Schutz); steht die öffentliche Adresse in `ALLOWED_ORIGINS`, funktioniert es auch bei
umgeschriebenem Host.

## Daten und Backups

Zwei Docker-Volumes enthalten alles: `myfood-pgdata` (Datenbank) und `myfood-uploads` (Rezeptbilder).

`scripts/backup.sh` sichert Datenbank (`pg_dump`, Custom-Format) und Bilder, 14 Tage rotierend:

```bash
BACKUP_DIR=/srv/backups/myfood ./scripts/backup.sh
```

Täglich per Cron, z. B. um 03:15:

```
15 3 * * * cd /opt/myfood && BACKUP_DIR=/srv/backups/myfood ./scripts/backup.sh >> backup.log 2>&1
```

Die Backups liegen auf demselben Server: kopiere sie zusätzlich an einen anderen Ort (zweite
Platte, anderer Rechner, verschlüsselter Cloud-Speicher). Sie enthalten Passwort-Hashes und
Sitzungen, behandle sie wie Zugangsdaten (Dateirechte sind auf den Eigentümer beschränkt).

**Wiederherstellen** (ersetzt alle aktuellen Daten, fragt vorher nach):

```bash
./scripts/restore.sh backups/db-20260101-031500.dump backups/uploads-20260101-031500.tar
```

Wiederherstellung und Sicherung wurden mit einem Testlauf geprüft: Daten löschen, aus dem Backup
zurückspielen, Anmeldung und Lebensmittel waren wieder da. Wiederhole den Test auf deinem Server
einmal, bevor du dich auf die Backups verlässt.

## Updates

```bash
git pull
docker compose --env-file .env.production up -d --build
```

Migrationen laufen beim Start der API. Vorher ein Backup ziehen.

## Zusätzliche Datenquellen und Lizenzen

- **Startliste** (`import-foods --starter`): gerundete Richtwerte für ca. 65 Grundlebensmittel,
  eigene Zusammenstellung. Eigene Werte (Verpackung) haben immer Vorrang.
- **Bundeslebensmittelschlüssel (BLS 4.0)**: wird nicht mitgeliefert. Die Lizenz des Max Rubner-Instituts
  ist vorab zu klären. Wer eine Datei rechtmäßig bezogen hat, importiert sie mit
  `import-foods --bls <datei.csv>` (CSV/TSV mit den Spalten `SBLS`, `name_d`, `ENERC`, `PROT625`,
  `CHO`, `FAT`, `FASAT`, `FIBT`, `SUGAR`, `NACL`). Leere Felder gelten als „unbekannt“, nie als 0.
  Die Datei in den Container: `docker compose cp datei.csv api:/tmp/bls.csv`.
- **Open Food Facts**: Produktabfrage per EAN, nur auf Anfrage der Nutzerin bzw. des Nutzers.
  Daten stehen unter der ODbL (Namensnennung: Open Food Facts contributors). Der Server braucht dafür
  ausgehenden Zugriff auf `world.openfoodfacts.org`; ohne funktioniert alles andere weiter.

## Fehlersuche

| Problem                                      | Ursache / Lösung                                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| „Anfrage von einer nicht erlaubten Herkunft“ | `ALLOWED_ORIGINS` fehlt oder der Reverse Proxy ändert den Host-Header                |
| Anmeldung klappt, aber man bleibt abgemeldet | Seite läuft über HTTP: Cookies sind `secure`, HTTPS einrichten                       |
| API startet nicht                            | `docker compose logs api`: meist fehlende Variable oder Datenbank noch nicht bereit  |
| Zu viele Anmeldeversuche                     | Rate-Limit (10 pro Minute); `TRUST_PROXY=true` ist gesetzt, damit die echte IP zählt |

## Entwicklung und Tests

- Entwicklung: `pnpm db:up`, `pnpm dev` (siehe README).
- Unit- und Integrationstests: `pnpm test` (Postgres nötig).
- E2E-Abnahmefluss (Rezept anlegen → für 5 Personen berechnen → vergleichen): `pnpm test:e2e`.
  Nutzt eine eigene Datenbank `myfood_e2e`, das installierte Chrome (`PLAYWRIGHT_CHANNEL`
  ändern, wenn nötig) und startet API und Frontend selbst auf den Ports 3100 und 5190.
