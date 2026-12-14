<script lang="ts">
  import { REASON_LABELS, STRATEGY_LABELS, type DashboardRecipe } from '$lib/api/types';
  import { date, euro, qty } from '$lib/format';

  let { data } = $props();
  const d = $derived(data.dashboard);
  const canWrite = $derived(data.me?.user.role !== 'viewer');
  const hello = $derived(data.me?.user.displayName ? `Hallo, ${data.me.user.displayName}` : 'Hallo');

  /** Wohin der Nutzer zum Beheben muss: Preise und Nährwerte stecken am Lebensmittel, der Rest im Rezept */
  const needsFood = (codes: string[]) => codes.some((c) => c === 'PRICE_MISSING' || c === 'NUTRIENT_MISSING');
</script>

<svelte:head><title>Dashboard – MyFood</title></svelte:head>

<div class="stack">
  <header class="row-between">
    <div class="page-head">
      <h1>{hello}</h1>
      <p>{data.me?.household.name} · Preise nach: {STRATEGY_LABELS[d.strategy]}</p>
    </div>
    {#if canWrite}<a class="btn btn-primary" href="/rezepte/neu">+ Neues Rezept</a>{/if}
  </header>

  {#if d.recipeCount === 0}
    <section class="card stack pad-l">
      <h2>So fängst du an</h2>
      <ol class="start">
        <li><a href="/einstellungen">Haushaltsmitglieder anlegen</a> – damit „Für den Haushalt kochen“ die richtigen Mengen rechnet.</li>
        <li><a href="/lebensmittel">Lebensmittel mit Nährwerten und Preisen erfassen</a> – oder beim Anlegen eines Rezepts direkt neu anlegen.</li>
        <li><a href="/rezepte/neu">Erstes Rezept anlegen</a> – Zutaten einfach einfügen, den Rest erkennt MyFood.</li>
      </ol>
    </section>
  {:else}
    <section class="tiles" aria-label="Kennzahlen">
      <div class="card tile">
        <small>Rezepte</small>
        <strong>{d.recipeCount}</strong>
        <span class="muted small">{d.completeCount} vollständig berechnet</span>
      </div>
      <div class="card tile">
        <small>Ø Kosten pro Portion</small>
        <strong>{d.averageCostPerServingCents === null ? '–' : euro(d.averageCostPerServingCents)}</strong>
        <span class="muted small">über Rezepte mit vollständigen Kosten</span>
      </div>
      <div class="card tile">
        <small>Ø Eiweiß pro Portion</small>
        <strong>{d.averageProteinPerServing === null ? '–' : `${qty(d.averageProteinPerServing, 0)} g`}</strong>
        <span class="muted small">über Rezepte mit vollständigen Nährwerten</span>
      </div>
      <div class="card tile" class:warn={d.incompleteCount > 0}>
        <small>Daten unvollständig</small>
        <strong>{d.incompleteCount}</strong>
        <span class="muted small">{d.incompleteCount === 0 ? 'alles berechenbar' : 'Rezepte mit Lücken'}</span>
      </div>
    </section>

    {#if d.incompleteCount > 0}
      <section class="card stack" aria-labelledby="h-inc">
        <div class="row-between">
          <h2 id="h-inc">Daten unvollständig</h2>
          <a class="small" href="/lebensmittel?unvollstaendig=1">Alle unvollständigen Lebensmittel</a>
        </div>
        <ul class="plain">
          {#each d.incomplete as r (r.id)}
            <li class="row-between inc">
              <span>
                <a href="/rezepte/{r.id}"><strong>{r.name}</strong></a>
                {#each r.reasons as reason (reason.code)}
                  <span class="badge warn">{REASON_LABELS[reason.code] ?? reason.code}{reason.count > 1 ? ` (${reason.count})` : ''}</span>{' '}
                {/each}
              </span>
              {#if canWrite}
                <a class="btn btn-s" href={needsFood(r.reasons.map((x) => x.code)) ? '/lebensmittel?unvollstaendig=1' : `/rezepte/${r.id}/bearbeiten`}>
                  Beheben
                </a>
              {/if}
            </li>
          {/each}
        </ul>
        {#if d.incompleteCount > d.incomplete.length}
          <p class="small muted">… und {d.incompleteCount - d.incomplete.length} weitere. <a href="/rezepte">Zur Rezeptübersicht</a></p>
        {/if}
      </section>
    {/if}

    <div class="cols">
      {@render ranking('Günstigste Rezepte', d.cheapest, (r) => `${euro(r.costPerServingCents)} pro Portion`)}
      {@render ranking('Eiweißreichste Rezepte', d.highestProtein, (r) => `${qty(r.protein, 0)} g Eiweiß pro Portion`)}
      <section class="card stack" aria-labelledby="h-recent">
        <h2 id="h-recent">Zuletzt gekocht</h2>
        {#if d.recentlyCooked.length === 0}
          <p class="muted">Noch nichts als gekocht eingetragen. Auf der Rezeptseite gibt es dafür den Knopf „Gekocht“.</p>
        {:else}
          <ul class="plain">
            {#each d.recentlyCooked as r (r.id)}
              <li class="row-between"><a href="/rezepte/{r.id}">{r.name}</a><span class="muted small">{date(r.lastCookedOn)}</span></li>
            {/each}
          </ul>
        {/if}
      </section>
    </div>
  {/if}
</div>

{#snippet ranking(title: string, list: DashboardRecipe[], value: (r: DashboardRecipe) => string)}
  <section class="card stack">
    <h2>{title}</h2>
    {#if list.length === 0}
      <p class="muted">Noch keine Rezepte mit vollständigen Daten.</p>
    {:else}
      <ol class="rank">
        {#each list as r (r.id)}
          <li class="row-between"><a href="/rezepte/{r.id}">{r.name}</a><span class="muted small">{value(r)}</span></li>
        {/each}
      </ol>
    {/if}
  </section>
{/snippet}

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: var(--space-4);
  }
  .tile {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .tile small {
    color: var(--muted);
    font-weight: 600;
  }
  .tile strong {
    font-size: var(--fs-2xl);
    letter-spacing: -0.02em;
  }
  .tile.warn strong {
    color: var(--warn);
  }
  .cols {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
    gap: var(--space-4);
    align-items: start;
  }
  ul.plain,
  ol.rank {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  ol.rank {
    counter-reset: r;
  }
  ol.rank li {
    counter-increment: r;
  }
  ol.rank li > a::before {
    content: counter(r) '. ';
    color: var(--muted);
  }
  .inc {
    align-items: center;
    padding: 6px 0;
    border-bottom: 1px solid var(--border);
  }
  .start {
    margin: 0;
    padding-left: 1.3em;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
</style>
