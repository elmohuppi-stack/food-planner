# Betrieb

Anleitung für den Produktionsbetrieb mit Docker Compose: Postgres, API und Nginx mit dem Frontend.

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
