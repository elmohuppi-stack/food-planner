# Manuelle Abnahmetests

Tests, die sich nicht sinnvoll automatisieren lassen. Ein Eintrag gilt erst als bestanden, wenn eine Person ihn mit Datum und Ergebnis abgehakt hat.

## T14 – Rezept aus eingefügtem Text in unter 3 Minuten

**Ziel (Plan, T14):** Ein Rezept mit 10 Zutaten lässt sich aus eingefügtem Text in unter 3 Minuten anlegen.

**Ablauf**

1. Dev-Umgebung starten (`pnpm db:up`, `pnpm dev`), anmelden.
2. Unter „Rezepte → Neues Rezept“ Name und Portionen eintragen.
3. Eine Zutatenliste mit 10 Zeilen einfügen, zum Beispiel:

   ```
   250 g Magerquark
   2 EL Olivenöl
   1 Zwiebel, gewürfelt
   2 Knoblauchzehen
   400 g Tomaten aus der Dose
   200 g Spaghetti
   1 TL Salz
   Pfeffer
   100 g Parmesan
   1 Bund Basilikum
   ```

4. „Zutaten erkennen“, gelbe und rote Zeilen prüfen bzw. zuordnen oder neu anlegen, speichern.
5. Zeit von Schritt 2 bis zur Speicherung stoppen.

**Ergebnis:** _offen – noch nicht von einer Person gemessen_

| Datum | Person | Dauer | Bestanden | Bemerkung |
| ----- | ------ | ----- | --------- | --------- |
|       |        |       |           |           |

**Stand der Automatisierung:** Der Ablauf (Einfügen, Erkennen, Zuordnen, Neu anlegen, Live-Kennzahlen, Speichern) wurde im Browser mit drei Zutaten durchgespielt. Die Zeitmessung mit 10 Zutaten und echten Lebensmitteln steht aus; sie hängt davon ab, wie viele Lebensmittel schon angelegt sind (BLS-Import, T18).
