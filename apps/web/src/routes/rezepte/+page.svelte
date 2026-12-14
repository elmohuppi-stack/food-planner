<script lang="ts">
  import { goto } from '$app/navigation';
  import { page as pageState } from '$app/state';
  import { untrack } from 'svelte';
  import { DIET_LABELS, STRATEGY_LABELS, type RecipeListItem } from '$lib/api/types';
  import Info from '$lib/components/Info.svelte';
  import Pagination from '$lib/components/Pagination.svelte';
  import RecipeBadges from '$lib/components/recipe/RecipeBadges.svelte';
  import { date, euro, minutes, qty, withUnit } from '$lib/format';
  import { withParams, type ParamValue } from '$lib/url-state';
  import { COST_STRATEGIES, DIET_FLAGS } from '@myfood/shared';

  let { data } = $props();
  const f = $derived(data.filters);
  const list = $derived(data.list);
  const canWrite = $derived(data.me?.user.role !== 'viewer');

  const link = (patch: Record<string, ParamValue>) => `/rezepte${withParams(pageState.url.search, patch)}`;
  const nav = (patch: Record<string, ParamValue>, opts: { reset?: boolean } = {}) =>
    goto(link(patch), { replace: true, reset: opts.reset ?? false });

  let search = $state(untrack(() => data.filters.q));
  let timer: ReturnType<typeof setTimeout> | undefined;
  function onSearch() {
    clearTimeout(timer);
    timer = setTimeout(() => nav({ q: search.trim() }), 300);
  }

  /** Zahlenfelder: erst bei Verlassen bzw. Enter übernehmen, damit die Liste nicht bei jedem Tastendruck lädt */
  function numberField(key: string) {
    return (e: Event) => nav({ [key]: (e.currentTarget as HTMLInputElement).value.trim() });
  }

  const SORTS: [string, string][] = [
    ['name', 'Name'],
    ['costPerServing', 'Kosten pro Portion'],
    ['kcal', 'Kalorien'],
    ['protein', 'Eiweiß'],
    ['proteinPerEuro', 'Eiweiß pro Euro'],
    ['time', 'Zeit'],
    ['lastCooked', 'Zuletzt gekocht'],
  ];

  const activeFilters = $derived(
    [f.category, f.tag, f.diet, f.strategy, f.costMax, f.kcalMax, f.proteinMin, f.timeMax].filter(Boolean).length +
      [f.favorite, f.complete, f.archived].filter(Boolean).length,
  );

  // ---- Auswahl für den Vergleich
  let selected = $state<string[]>([]);
  function toggle(id: string) {
    selected = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id].slice(-4);
  }
  const compareHref = $derived(`/rezepte/vergleich?ids=${selected.join(',')}`);

  function cost(r: RecipeListItem) {
    const m = r.metrics;
    return m ? euro(m.costPerServingCents, m.costComplete) : '–';
  }
  const strategyName = $derived(STRATEGY_LABELS[list.strategy]);
</script>

<svelte:head><title>Rezepte – MyFood</title></svelte:head>

<div class="stack">
  <header class="row-between">
    <div class="page-head">
      <h1>Kochbuch</h1>
      <p>{list.total} {list.total === 1 ? 'Rezept' : 'Rezepte'} · Preise nach: {strategyName}</p>
    </div>
    {#if canWrite}<div class="row"><a class="btn" href="/rezepte/import">Text importieren</a><a class="btn btn-primary" href="/rezepte/neu">+ Neues Rezept</a></div>{/if}
  </header>

  <section class="card stack" aria-label="Suche und Filter">
    <div class="row">
      <label class="sr-only" for="q">Rezepte durchsuchen</label>
      <input id="q" class="input search" type="search" placeholder="Rezept suchen …" bind:value={search} oninput={onSearch} />
      <label class="row sel">
        <span class="small muted">Sortierung</span>
        <select class="select" value={f.sort} onchange={(e) => nav({ sort: e.currentTarget.value === 'name' ? '' : e.currentTarget.value })}>
          {#each SORTS as [v, l] (v)}<option value={v}>{l}</option>{/each}
        </select>
      </label>
      <button class="btn btn-s" onclick={() => nav({ dir: (f.dir || (['name', 'time'].includes(f.sort) ? 'asc' : 'desc')) === 'asc' ? 'desc' : 'asc' })} aria-label="Sortierrichtung umkehren">
        {(f.dir || (['name', 'time'].includes(f.sort) ? 'asc' : 'desc')) === 'asc' ? '↑ aufsteigend' : '↓ absteigend'}
      </button>
      <div class="seg" role="group" aria-label="Ansicht">
        <button class="chip" aria-pressed={f.view === 'karten'} onclick={() => nav({ ansicht: '' })}>Karten</button>
        <button class="chip" aria-pressed={f.view === 'tabelle'} onclick={() => nav({ ansicht: 'tabelle' })}>Tabelle</button>
      </div>
    </div>

    <details class="filters" open={activeFilters > 0}>
      <summary>Filter {#if activeFilters > 0}<span class="badge">{activeFilters} aktiv</span>{/if}</summary>
      <div class="stack filter-body">
        <div class="row">
          <button class="chip" aria-pressed={f.favorite} onclick={() => nav({ favorit: !f.favorite })}>★ Favoriten</button>
          <button class="chip" aria-pressed={f.complete} onclick={() => nav({ vollstaendig: !f.complete })}>Nur vollständig berechnet</button>
          <button class="chip" aria-pressed={f.archived} onclick={() => nav({ archiv: !f.archived })}>Archivierte zeigen</button>
        </div>
        <div class="grid">
          <label class="field">
            Kategorie
            <select class="select" value={f.category} onchange={(e) => nav({ kategorie: e.currentTarget.value })}>
              <option value="">Alle</option>
              {#each data.reference?.recipeCategories ?? [] as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
            </select>
          </label>
          <label class="field">
            Ernährung
            <select class="select" value={f.diet} onchange={(e) => nav({ ernaehrung: e.currentTarget.value })}>
              <option value="">Alle</option>
              {#each DIET_FLAGS as d (d)}<option value={d}>{DIET_LABELS[d]}</option>{/each}
            </select>
          </label>
          <label class="field">
            Tag
            <input class="input" value={f.tag} placeholder="z. B. Schnell" onchange={(e) => nav({ tag: e.currentTarget.value.trim() })} />
          </label>
          <label class="field">
            Preisbasis
            <select class="select" value={f.strategy} onchange={(e) => nav({ strategie: e.currentTarget.value })}>
              <option value="">Standard des Haushalts</option>
              {#each COST_STRATEGIES as s (s)}<option value={s}>{STRATEGY_LABELS[s]}</option>{/each}
            </select>
          </label>
          <label class="field">
            Max. Kosten pro Portion (€)
            <input class="input" inputmode="decimal" value={f.costMax} placeholder="z. B. 2,50" onchange={numberField('kostenMax')} />
          </label>
          <label class="field">
            Max. Kalorien pro Portion
            <input class="input" inputmode="numeric" value={f.kcalMax} placeholder="z. B. 600" onchange={numberField('kcalMax')} />
          </label>
          <label class="field">
            Min. Eiweiß pro Portion (g)
            <input class="input" inputmode="numeric" value={f.proteinMin} placeholder="z. B. 30" onchange={numberField('eiweissMin')} />
          </label>
          <label class="field">
            Max. Zeit (min)
            <input class="input" inputmode="numeric" value={f.timeMax} placeholder="z. B. 30" onchange={numberField('zeitMax')} />
          </label>
        </div>
        {#if activeFilters > 0 || f.q}
          <div><a class="btn btn-s" href="/rezepte{f.view === 'tabelle' ? '?ansicht=tabelle' : ''}">Alle Filter zurücksetzen</a></div>
        {/if}
      </div>
    </details>
  </section>

  {#if selected.length > 0}
    <div class="notice compare" role="status">
      <span>{selected.length} ausgewählt (zwei bis vier vergleichbar)</span>
      <span class="row">
        {#if selected.length >= 2}<a class="btn btn-primary btn-s" href={compareHref}>Vergleichen</a>{/if}
        <button class="btn btn-s" onclick={() => (selected = [])}>Auswahl aufheben</button>
      </span>
    </div>
  {/if}

  {#if list.items.length === 0}
    <div class="card empty">
      {#if f.q || activeFilters > 0}
        Keine Rezepte für diese Filter. <a href="/rezepte">Filter zurücksetzen</a>
      {:else}
        Noch keine Rezepte. {#if canWrite}<a href="/rezepte/neu">Lege das erste an</a> – Zutaten kannst du einfach einfügen.{/if}
      {/if}
    </div>
  {:else if f.view === 'karten'}
    <ul class="cards">
      {#each list.items as r (r.id)}
        <li class="rcard">
          <label class="pick"><input type="checkbox" checked={selected.includes(r.id)} onchange={() => toggle(r.id)} /><span class="sr-only">{r.name} zum Vergleich auswählen</span></label>
          <a class="imgwrap" href="/rezepte/{r.id}" tabindex="-1" aria-hidden="true">
            {#if r.image}<img src={r.image.thumbUrl} alt="" loading="lazy" />{:else}<span class="ph">🍽</span>{/if}
          </a>
          <div class="body stack-s">
            <a class="title" href="/rezepte/{r.id}">{#if r.isFavorite}<span title="Favorit">★ </span>{/if}{r.name}</a>
            <div class="muted small">{r.totalMinutes ?? r.prepMinutes ? minutes(r.totalMinutes ?? r.prepMinutes) : 'Zeit unbekannt'} · {qty(r.servings)} Portionen{#if r.archived} · archiviert{/if}</div>
            <div class="facts">
              <span><strong>{cost(r)}</strong><small>pro Portion</small></span>
              <span><strong>{r.metrics ? withUnit(r.metrics.kcal, 'kcal', r.metrics.requiredNutritionComplete) : '–'}</strong><small>Kalorien</small></span>
              <span><strong>{r.metrics ? withUnit(r.metrics.protein, 'g', r.metrics.requiredNutritionComplete) : '–'}</strong><small>Eiweiß</small></span>
            </div>
            <div class="row tags"><RecipeBadges metrics={r.metrics} /></div>
          </div>
        </li>
      {/each}
    </ul>
  {:else}
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th class="sel-col"><span class="sr-only">Auswahl</span></th>
            <th>Rezept</th>
            <th class="num">Zeit</th>
            <th class="num">Kosten/Portion</th>
            <th class="num">kcal</th>
            <th class="num">Eiweiß</th>
            <th class="num">Eiweiß/€ <Info text="Gramm Eiweiß je Euro Kosten pro Portion" /></th>
            <th>Zuletzt gekocht</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {#each list.items as r (r.id)}
            <tr>
              <td><input type="checkbox" aria-label="{r.name} zum Vergleich auswählen" checked={selected.includes(r.id)} onchange={() => toggle(r.id)} /></td>
              <td><a href="/rezepte/{r.id}"><strong>{#if r.isFavorite}★ {/if}{r.name}</strong></a>{#if r.archived} <span class="badge neutral">archiviert</span>{/if}</td>
              <td class="num">{r.totalMinutes ?? r.prepMinutes ? minutes(r.totalMinutes ?? r.prepMinutes) : '–'}</td>
              <td class="num">{cost(r)}</td>
              <td class="num">{r.metrics ? withUnit(r.metrics.kcal, 'kcal', r.metrics.requiredNutritionComplete) : '–'}</td>
              <td class="num">{r.metrics ? withUnit(r.metrics.protein, 'g', r.metrics.requiredNutritionComplete) : '–'}</td>
              <td class="num">{r.metrics?.proteinPerEuro != null ? qty(r.metrics.proteinPerEuro, 1) + ' g' : '–'}</td>
              <td>{date(r.lastCookedOn)}</td>
              <td><RecipeBadges metrics={r.metrics} /></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  <Pagination page={list.page} pageSize={list.pageSize} total={list.total} href={(p) => link({ seite: p })} />
</div>

<style>
  .search {
    flex: 1 1 240px;
    max-width: 420px;
  }
  .sel .select {
    width: auto;
  }
  .seg {
    display: inline-flex;
    gap: 6px;
  }
  .filters summary {
    cursor: pointer;
    font-weight: 600;
    padding: 4px 0;
  }
  .filter-body {
    margin-top: var(--space-3);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: var(--space-3);
  }
  .compare {
    justify-content: space-between;
    align-items: center;
    position: sticky;
    top: 8px;
    z-index: 10;
  }
  .cards {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: var(--space-4);
  }
  .rcard {
    position: relative;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    overflow: hidden;
  }
  .pick {
    position: absolute;
    top: 8px;
    left: 8px;
    z-index: 2;
    background: var(--surface);
    border-radius: 6px;
    padding: 4px 6px;
    display: flex;
    box-shadow: var(--shadow);
  }
  .imgwrap {
    display: block;
    aspect-ratio: 4 / 3;
    background: var(--surface-2);
  }
  .imgwrap img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .ph {
    display: grid;
    place-items: center;
    height: 100%;
    font-size: 2.4rem;
    opacity: 0.35;
  }
  .body {
    padding: var(--space-3) var(--space-4) var(--space-4);
  }
  .title {
    font-size: var(--fs-l);
    font-weight: 650;
    color: var(--text);
    letter-spacing: -0.01em;
  }
  .facts {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  .facts span {
    display: flex;
    flex-direction: column;
  }
  .facts small {
    color: var(--muted);
    font-size: 0.72rem;
  }
  .tags {
    gap: 6px;
  }
  .sel-col {
    width: 36px;
  }
</style>
