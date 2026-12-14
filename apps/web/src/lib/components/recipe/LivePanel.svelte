<script lang="ts">
  import type { CalcResponse } from '$lib/api/types';
  import Info from '$lib/components/Info.svelte';
  import { euro, prettyIssue, withUnit } from '$lib/format';

  let { live, busy, failed }: { live: CalcResponse | null; busy: boolean; failed: boolean } = $props();

  const cost = $derived(live?.perServing.costCents);
  const n = $derived(live?.perServing.nutrients);
  const rows = $derived(
    n
      ? ([
          ['Kalorien', n.energy_kcal, 'kcal'],
          ['Eiweiß', n.protein, 'g'],
          ['Kohlenhydrate', n.carbs, 'g'],
          ['Fett', n.fat, 'g'],
        ] as const)
      : [],
  );
</script>

<section class="card stack" aria-labelledby="h-live" aria-live="polite">
  <div class="row-between">
    <h2 id="h-live">Pro Portion</h2>
    {#if busy}<span class="small muted">rechnet …</span>{/if}
  </div>
  {#if failed}
    <p class="muted small">Die Vorschau ist gerade nicht verfügbar. Speichern funktioniert trotzdem.</p>
  {/if}
  {#if live && cost}
    <div class="big">
      {euro(cost.value, cost.complete)}
      {#if !cost.complete}<Info text="Mindestwert: Für manche Zutaten fehlt ein Preis oder eine Zuordnung." />{/if}
    </div>
    <dl class="nutr">
      {#each rows as [label, m, unit] (label)}
        <dt>{label}</dt>
        <dd>{withUnit(m.value, unit, m.complete)}</dd>
      {/each}
    </dl>
    {#if live.issues.length > 0}
      <div class="notice warn">
        <div class="stack-s">
          <strong>{live.issues.length} Hinweis{live.issues.length === 1 ? '' : 'e'}</strong>
          <ul class="issues">
            {#each live.issues.slice(0, 6) as i, idx (idx)}<li>{prettyIssue(i.message)}</li>{/each}
          </ul>
          {#if live.issues.length > 6}<span class="small">… und {live.issues.length - 6} weitere</span>{/if}
        </div>
      </div>
    {:else if live.ingredients.length > 0}
      <div class="notice">Alle Zutaten sind berechenbar.</div>
    {/if}
    <p class="small muted">Preisbasis: {live.strategy === 'last_purchase' ? 'letzter Einkauf' : live.strategy === 'cheapest' ? 'günstigster Preis' : live.strategy === 'average' ? 'Durchschnitt' : 'Referenzpreis'} · Stand {live.asOf}</p>
  {:else}
    <p class="muted">Füge Zutaten hinzu, dann siehst du hier Kosten und Nährwerte.</p>
  {/if}
</section>

<style>
  .big {
    font-size: var(--fs-2xl);
    font-weight: 700;
    letter-spacing: -0.02em;
  }
  .nutr {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 6px 12px;
    margin: 0;
  }
  .nutr dt {
    color: var(--muted);
  }
  .nutr dd {
    margin: 0;
    text-align: right;
    font-weight: 600;
  }
  .issues {
    margin: 0;
    padding-left: 18px;
    font-size: var(--fs-s);
  }
</style>
