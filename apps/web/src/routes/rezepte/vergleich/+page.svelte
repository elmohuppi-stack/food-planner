<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { STRATEGY_LABELS, type CostStrategy } from '$lib/api/types';
  import Chart from '$lib/components/Chart.svelte';
  import Info from '$lib/components/Info.svelte';
  import { euro, minutes, qty, withUnit } from '$lib/format';
  import { withParams } from '$lib/url-state';
  import { COST_STRATEGIES } from '@myfood/shared';

  import type { CompareItem } from './+page';

  type Item = CompareItem;
  let { data } = $props();
  const items = $derived(data.compare?.items ?? []);
  const strategy = $derived(data.compare?.strategy);

  const COLORS = ['#2f6b4f', '#c9822b', '#4a78a8', '#a65b7a'];
  const cents = (v: string | null | undefined) => (v == null ? 0 : Math.round(Number(v)) / 100);

  const costChart = $derived({
    type: 'bar' as const,
    data: {
      labels: items.map((i) => i.name),
      datasets: [
        {
          label: 'Kosten pro Portion (€)',
          data: items.map((i) => cents(i.metrics?.costPerServingCents)),
          backgroundColor: items.map((_, n) => COLORS[n % COLORS.length]!),
        },
      ],
    },
    options: { plugins: { legend: { display: false } } },
  });
  const macroChart = $derived({
    type: 'bar' as const,
    data: {
      labels: items.map((i) => i.name),
      datasets: [
        { label: 'Eiweiß (g)', data: items.map((i) => i.metrics?.protein ?? 0), backgroundColor: '#2f6b4f' },
        { label: 'Kohlenhydrate (g)', data: items.map((i) => i.metrics?.carbs ?? 0), backgroundColor: '#c9822b' },
        { label: 'Fett (g)', data: items.map((i) => i.metrics?.fat ?? 0), backgroundColor: '#4a78a8' },
      ],
    },
    options: { plugins: { legend: { position: 'bottom' as const } } },
  });
  const kcalChart = $derived({
    type: 'bar' as const,
    data: {
      labels: items.map((i) => i.name),
      datasets: [
        {
          label: 'Kalorien pro Portion',
          data: items.map((i) => i.metrics?.kcal ?? 0),
          backgroundColor: items.map((_, n) => COLORS[n % COLORS.length]!),
        },
      ],
    },
    options: { plugins: { legend: { display: false } } },
  });

  const anyIncomplete = $derived(items.some((i) => !i.metrics || !i.metrics.costComplete || !i.metrics.requiredNutritionComplete));

  const rows = $derived<[string, (i: Item) => string][]>(
    items.length === 0
      ? []
      : [
          ['Portionen', (i: Item) => qty(i.servings)],
          ['Zeit', (i: Item) => (i.totalMinutes ? minutes(i.totalMinutes) : '–')],
          ['Kosten pro Portion', (i: Item) => (i.metrics ? euro(i.metrics.costPerServingCents, i.metrics.costComplete) : '–')],
          ['Gesamtkosten', (i: Item) => (i.metrics ? euro(i.metrics.totalCostCents, i.metrics.costComplete) : '–')],
          ['Kalorien', (i: Item) => (i.metrics ? withUnit(i.metrics.kcal, 'kcal', i.metrics.requiredNutritionComplete) : '–')],
          ['Eiweiß', (i: Item) => (i.metrics ? withUnit(i.metrics.protein, 'g', i.metrics.requiredNutritionComplete, 1) : '–')],
          ['Kohlenhydrate', (i: Item) => (i.metrics ? withUnit(i.metrics.carbs, 'g', i.metrics.requiredNutritionComplete, 1) : '–')],
          ['Fett', (i: Item) => (i.metrics ? withUnit(i.metrics.fat, 'g', i.metrics.requiredNutritionComplete, 1) : '–')],
          ['Ballaststoffe', (i: Item) => (i.metrics ? withUnit(i.metrics.fiber, 'g', i.metrics.nutritionComplete, 1) : '–')],
          ['Eiweiß pro Euro', (i: Item) => (i.metrics?.proteinPerEuro != null ? `${qty(i.metrics.proteinPerEuro, 1)} g` : '–')],
        ]
  );
</script>

<svelte:head><title>Rezepte vergleichen – MyFood</title></svelte:head>

<div class="stack">
  <a class="small" href="/rezepte">← Alle Rezepte</a>
  <header class="row-between">
    <div class="page-head">
      <h1>Rezepte vergleichen</h1>
      {#if strategy}<p>Alle Werte pro Standardportion · Preise nach: {STRATEGY_LABELS[strategy]}</p>{/if}
    </div>
    {#if data.compare}
      <label class="row">
        <span class="small muted">Preisbasis</span>
        <select class="select sel" value={data.compare.strategy} onchange={(e) => goto(`/rezepte/vergleich${withParams(page.url.search, { strategie: e.currentTarget.value })}`, { replace: true, reset: false })}>
          {#each COST_STRATEGIES as s (s)}<option value={s}>{STRATEGY_LABELS[s as CostStrategy]}</option>{/each}
        </select>
      </label>
    {/if}
  </header>

  {#if !data.compare}
    <div class="card empty">
      Wähle in der <a href="/rezepte">Rezeptübersicht</a> zwei bis vier Rezepte zum Vergleichen aus.
    </div>
  {:else}
    {#if anyIncomplete}
      <div class="notice warn" role="status">
        Bei manchen Rezepten fehlen Preise oder Nährwerte. Werte mit „≥“ sind Mindestwerte; der Vergleich kann dadurch verzerrt sein.
      </div>
    {/if}

    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th><span class="sr-only">Kennzahl</span></th>
            {#each items as i, n (i.id)}
              <th><a href="/rezepte/{i.id}"><span class="dot" style="background:{COLORS[n % COLORS.length]}"></span>{i.name}</a>{#if i.archived} <span class="badge neutral">archiviert</span>{/if}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each rows as [label, fn] (label)}
            <tr>
              <th scope="row">{label}{#if label === 'Eiweiß pro Euro'} <Info text="Gramm Eiweiß je Euro Kosten pro Portion" />{/if}</th>
              {#each items as i (i.id)}<td class="num">{fn(i)}</td>{/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <div class="charts">
      <section class="card stack"><h2>Kosten pro Portion</h2><Chart config={costChart} label="Kosten pro Portion je Rezept" /></section>
      <section class="card stack"><h2>Kalorien pro Portion</h2><Chart config={kcalChart} label="Kalorien pro Portion je Rezept" /></section>
      <section class="card stack wide"><h2>Makronährstoffe pro Portion</h2><Chart config={macroChart} label="Eiweiß, Kohlenhydrate und Fett pro Portion je Rezept" /></section>
    </div>
  {/if}
</div>

<style>
  .sel {
    width: auto;
  }
  .dot {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    margin-right: 6px;
  }
  tbody th {
    color: var(--muted);
    background: var(--surface-2);
  }
  .charts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
    gap: var(--space-4);
  }
  .wide {
    grid-column: 1 / -1;
  }
</style>
