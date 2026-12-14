<script lang="ts">
  import { LEGAL } from '$lib/legal';
</script>

<svelte:head><title>Datenschutz – MyFood</title></svelte:head>

<article class="stack legal-page">
  <h1>Datenschutz bei MyFood</h1>
  <p>
    MyFood ist ein privates Kochbuch mit Kosten- und Nährwertrechnung. Es gibt keine Selbstregistrierung:
    Konten legt der Betreiber an. Diese Seite beschreibt nur, was MyFood selbst verarbeitet. Server-Logs,
    Hosting, TLS, Betroffenenrechte und die Angaben zur verantwortlichen Stelle stehen in der
    <a href={LEGAL.centralPrivacyUrl}>gemeinsamen Datenschutzerklärung</a> und im
    <a href={LEGAL.impressumUrl}>Impressum</a>.
  </p>

  <h2>Verantwortlicher</h2>
  <p>{LEGAL.name}, <a href="mailto:{LEGAL.email}">{LEGAL.email}</a></p>

  <h2>Konto und Anmeldung</h2>
  <ul>
    <li>Gespeichert werden E-Mail-Adresse, Anzeigename, Rolle und ein Passwort-Hash (nie das Passwort selbst).</li>
    <li>
      Nach der Anmeldung setzt MyFood ein Sitzungs-Cookie <code>myfood_session</code>. Es ist für die Anmeldung
      erforderlich, <code>httpOnly</code> und läuft nach 30 Tagen ab oder beim Abmelden.
    </li>
    <li>Die Löschung des Kontos und aller Daten des Haushalts veranlasst du per E-Mail an den Verantwortlichen.</li>
  </ul>

  <h2>Inhalte, die du eingibst</h2>
  <p>
    Rezepte, Lebensmittel, Preise, Haushaltsmitglieder (Name und Portionsfaktor), Kochprotokoll und hochgeladene
    Rezeptbilder werden auf dem Server gespeichert. Von Bildern werden Metadaten wie Aufnahmeort (EXIF) entfernt.
    Die Daten sind nur für Mitglieder desselben Haushalts sichtbar. Eine Weitergabe an Dritte erfolgt nicht.
  </p>

  <h2>Speicher im Browser</h2>
  <ul>
    <li><code>localStorage</code>: die gewählte Darstellung (hell, dunkel, automatisch) unter dem Schlüssel <code>myfood-theme</code>.</li>
    <li><code>sessionStorage</code>: kurzzeitig der Entwurf beim Rezeptimport, bis du ihn im Editor geöffnet hast.</li>
    <li>Service Worker: speichert die App-Oberfläche, damit sie sich schneller öffnet. Er speichert keine Rezeptdaten.</li>
  </ul>
  <p>Alles davon ist für den Betrieb erforderlich; es gibt kein Tracking und keine Reichweitenmessung.</p>

  <h2>Externe Dienste</h2>
  <p>
    Fragst du ein Produkt per Barcode ab, sendet der Server die EAN-Nummer an
    <a href="https://world.openfoodfacts.org" rel="noopener noreferrer">Open Food Facts</a> (gemeinnützige
    Datenbank; Daten unter ODbL, Namensnennung: Open Food Facts contributors). Übertragen wird nur die Nummer,
    mit generischer Kennung des Servers und ohne Bezug zu dir. Ohne diese Abfrage findet kein Abruf statt.
  </p>
</article>

<style>
  .legal-page {
    max-width: 46rem;
    margin: 0 auto;
    padding: var(--space-4);
  }
  ul {
    margin: 0;
    padding-left: 1.3em;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
</style>
