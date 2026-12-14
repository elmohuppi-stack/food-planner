<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import { untrack } from 'svelte';
  import { api, messageOf } from '$lib/api/client';
  import {
    DIET_LABELS,
    PRICE_KIND_LABELS,
    STRATEGY_LABELS,
    type CalcResponse,
    type CostStrategy,
  } from '$lib/api/types';
  import Chart from '$lib/components/Chart.svelte';
  import ErrorNotice from '$lib/components/ErrorNotice.svelte';
  import Info from '$lib/components/Info.svelte';
  import { date, euro, minutes, prettyIssue, qty, withUnit } from '$lib/format';
  import { factorFor, householdTarget, scaledAmount } from '$lib/scaling';
  import { toasts } from '$lib/toast.svelte';
  import { COST_STRATEGIES } from '@myfood/shared';

  let { data } = $props();
  const recipe = $derived(data.recipe);
  const canWrite = $derived(data.me?.user.role !== 'viewer');
  const nutrientDefs = $derived(data.reference?.nutrients ?? []);

  // ---------------------------------------------------------------- Portionsrechner
  let target = $state(untrack(() => data.recipe.servings));
  let targetText = $state(untrack(() => String(data.recipe.servings).replace('.', ',')));
  let householdMode = $state(false);
  const householdPortions = $derived(householdTarget(data.members));
  const factor = $derived(factorFor(recipe.servings, target));

  function setTarget(n: number, household = false) {
    if (!Number.isFinite(n) || n <= 0) return;
    target = Math.min(999, Math.round(n * 100) / 100);
    targetText = String(target).replace('.', ',');
    householdMode = household;
  }
  function step(delta: number) {
    setTarget(Math.max(0.5, target + delta));
  }
  function onTargetInput() {
    const n = Number(targetText.replace(',', '.'));
    if (Number.isFinite(n) && n > 0) {
      target = Math.min(999, n);
      householdMode = false;
    }
  }

  // ---------------------------------------------------------------- Berechnung beim Server
  let strategy = $state<CostStrategy | ''>('');
  let calc = $state<CalcResponse | null>(null);
  let calcError = $state<unknown>(null);
  let calcBusy = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  $effect(() => {
    const t = target;
    const s = strategy;
    const id = recipe.id;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++seq;
      calcBusy = true;
      try {
        const res = await api.get<CalcResponse>(`/recipes/${id}/calculate`, {
          params: { servings: t, strategy: s || undefined, perMember: true },
        });
        if (mine !== seq) return;
        calc = res;
        calcError = null;
      } catch (err) {
        if (mine === seq) calcError = err;
      } finally {
        if (mine === seq) calcBusy = false;
      }
    }, 250);
    return () => clearTimeout(timer);
  });

  // ---------------------------------------------------------------- Tabs
  type Tab = 'rezept' | 'kosten' | 'naehrwerte';
  let tab = $state<Tab>('rezept');
  const tabs: [Tab, string][] = [
    ['rezept', 'Zutaten und Zubereitung'],
    ['kosten', 'Kosten'],
    ['naehrwerte', 'Nährwerte'],
  ];
  function onTabKey(e: KeyboardEvent) {
    const i = tabs.findIndex(([t]) => t === tab);
    if (e.key === 'ArrowRight') tab = tabs[(i + 1) % tabs.length]![0];
    else if (e.key === 'ArrowLeft') tab = tabs[(i - 1 + tabs.length) % tabs.length]![0];
    else return;
    e.preventDefault();
    document.getElementById(`tab-${tab}`)?.focus();
  }

  // ---------------------------------------------------------------- Zutaten gruppiert
  const groups = $derived.by(() => {
    const out: { label: string | null; items: typeof recipe.ingredients }[] = [];
    for (const i of recipe.ingredients) {
      const last = out[out.length - 1];
      if (last && last.label === i.groupLabel) last.items.push(i);
      else out.push({ label: i.groupLabel, items: [i] });
    }
    return out;
  });

  // ---------------------------------------------------------------- Aktionen
  let busy = $state(false);
  let error = $state<unknown>(null);
  async function cooked() {
    busy = true;
    try {
      await api.post(`/recipes/${recipe.id}/cooked`, { servings: target });
      await invalidateAll();
      toasts.show('Als gekocht eingetragen.');
    } catch (err) {
      toasts.show(messageOf(err), 'error');
    } finally {
      busy = false;
    }
  }
  async function archive() {
    if (!confirm(`„${recipe.name}“ archivieren? Das Rezept verschwindet aus der Übersicht.`)) return;
    busy = true;
    try {
      await api.delete(`/recipes/${recipe.id}`);
      toasts.show('Rezept archiviert.');
      await goto('/rezepte');
    } catch (err) {
      error = err;
    } finally {
      busy = false;
    }
  }

  // ---------------------------------------------------------------- Bildschirm anlassen (Küche)
  let wake = $state<WakeLockSentinel | null>(null);
  const wakeSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  async function toggleWake() {
    if (wake) {
      await wake.release();
      wake = null;
      return;
    }
    try {
      wake = await navigator.wakeLock.request('screen');
      wake.addEventListener('release', () => (wake = null));
    } catch {
      toasts.show('Der Bildschirm konnte nicht wachgehalten werden.', 'error');
    }
  }
  $effect(() => () => void wake?.release());

  // ---------------------------------------------------------------- Kosten / Nährwerte
  const perServing = $derived(calc?.perServing);
  const nutr = (code: string) => perServing?.nutrients[code as keyof typeof perServing.nutrients];
  const ingNames = $derived(new Map((calc?.ingredients ?? []).map((i) => [i.id, i])));
  const ingredientRows = $derived(
    recipe.ingredients.map((i) => ({ ing: i, res: ingNames.get(i.id) ?? null })),
  );

  const macroChart = $derived.by(() => {
    const p = Number(nutr('protein')?.value ?? 0);
    const c = Number(nutr('carbs')?.value ?? 0);
    const f = Number(nutr('fat')?.value ?? 0);
    return {
      type: 'doughnut' as const,
      data: {
        labels: ['Eiweiß', 'Kohlenhydrate', 'Fett'],
        datasets: [
          {
            data: [p, c, f].map((v) => Math.round(v * 10) / 10),
            backgroundColor: ['#2f6b4f', '#c9822b', '#4a78a8'],
            borderWidth: 0,
          },
        ],
      },
      options: {
        plugins: {
          legend: { position: 'bottom' as const },
          tooltip: { callbacks: { label: (ctx: { label: string; parsed: number }) => `${ctx.label}: ${qty(ctx.parsed, 1)} g pro Portion` } },
        },
      },
    };
  });
  const hasMacros = $derived(['protein', 'carbs', 'fat'].some((c) => Number(nutr(c)?.value ?? 0) > 0));

  /** Hinweise, die die Vollständigkeit betreffen: fehlende Zusatz-Nährwerte (z. B. Zucker) stören nicht */
  const REQUIRED = ['energy_kcal', 'protein', 'carbs', 'fat'];
  const importantIssues = $derived(
    (calc?.issues ?? []).filter(
      (i) => i.blocking && (i.type !== 'NUTRIENT_MISSING' || !i.nutrient || REQUIRED.includes(i.nutrient)),
    ),
  );

  const strategyUsed = $derived((calc?.strategy ?? recipe.metrics?.costStrategy) as CostStrategy | undefined);
  const qualityLabel = { current: 'aktuell', estimated: 'geschätzt', historical: 'älter' } as const;
</script>

<svelte:head><title>{recipe.name} – MyFood</title></svelte:head>

<article class="stack">
  <a class="small" href="/rezepte">← Alle Rezepte</a>

  <header class="row-between">
    <div class="page-head">
      <h1>{#if recipe.isFavorite}<span title="Favorit">★ </span>{/if}{recipe.name}</h1>
      <p class="row meta">
        {#if recipe.totalMinutes ?? recipe.prepMinutes}<span>⏱ {minutes(recipe.totalMinutes ?? recipe.prepMinutes)}</span>{/if}
        {#if recipe.difficulty}<span>{['einfach', 'mittel', 'anspruchsvoll'][recipe.difficulty - 1]}</span>{/if}
        {#if recipe.cookedCount > 0}<span>{recipe.cookedCount}× gekocht, zuletzt {date(recipe.lastCookedOn)}</span>{/if}
        {#each recipe.categories as c (c.id)}<span class="badge neutral">{c.name}</span>{/each}
        {#each recipe.tags as t (t)}<span class="badge neutral">#{t}</span>{/each}
        {#each calc?.dietFlags ?? recipe.metrics?.dietFlags ?? [] as d (d)}<span class="badge">{DIET_LABELS[d]}</span>{/each}
        {#if recipe.archived}<span class="badge warn">archiviert</span>{/if}
      </p>
    </div>
    {#if canWrite}
      <div class="row">
        <button class="btn btn-primary" onclick={cooked} disabled={busy}>✓ Gekocht</button>
        <a class="btn" href="/rezepte/{recipe.id}/bearbeiten">Bearbeiten</a>
        {#if !recipe.archived}<button class="btn btn-danger" onclick={archive} disabled={busy}>Archivieren</button>{/if}
      </div>
    {/if}
  </header>

  {#if error}<ErrorNotice {error} />{/if}

  <div class="top">
    {#if recipe.image}
      <img class="hero" src={recipe.image.url} alt="Foto von {recipe.name}" />
    {/if}
    <div class="stack grow">
      {#if recipe.description}<p class="desc">{recipe.description}</p>{/if}

      <section class="card stack calc" aria-labelledby="h-calc">
        <h2 id="h-calc">Portionsrechner</h2>
        <div class="row">
          <button class="btn stepbtn" onclick={() => step(-1)} aria-label="Eine Portion weniger" disabled={target <= 1}>−</button>
          <label class="sr-only" for="target">Portionen</label>
          <input id="target" class="input tgt" inputmode="decimal" bind:value={targetText} oninput={onTargetInput} />
          <button class="btn stepbtn" onclick={() => step(1)} aria-label="Eine Portion mehr">+</button>
          <span class="muted">Portionen</span>
        </div>
        <div class="row">
          <button class="chip" aria-pressed={!householdMode && target === recipe.servings} onclick={() => setTarget(recipe.servings)}>Originalrezept ({qty(recipe.servings)})</button>
          <button class="chip" aria-pressed={householdMode} disabled={householdPortions <= 0} onclick={() => setTarget(householdPortions, true)} title="Summe der Portionsfaktoren aller aktiven Haushaltsmitglieder">
            Für den Haushalt ({qty(householdPortions)})
          </button>
        </div>
        {#if data.members.filter((m) => m.active).length === 0}
          <p class="small muted">Lege unter <a href="/einstellungen">Einstellungen</a> Haushaltsmitglieder an, dann rechnet „Für den Haushalt“.</p>
        {/if}
        {#if factor !== 1}<p class="small muted">Alle Mengen mit {qty(factor, 2)} multipliziert.</p>{/if}
      </section>
    </div>
  </div>

  <!-- Kennzahlen -->
  <section class="facts card" aria-label="Kennzahlen für {qty(target)} Portionen" aria-live="polite">
    <div>
      <small>Gesamtkosten</small>
      <strong>{calc ? euro(calc.totals.costCents.value, calc.totals.costCents.complete) : '–'}</strong>
    </div>
    <div>
      <small>pro Portion</small>
      <strong>{calc ? euro(perServing?.costCents.value, perServing?.costCents.complete) : '–'}</strong>
    </div>
    <div>
      <small>Kalorien/Portion</small>
      <strong>{calc ? withUnit(nutr('energy_kcal')?.value, 'kcal', !!nutr('energy_kcal')?.complete) : '–'}</strong>
    </div>
    <div>
      <small>Eiweiß/Portion</small>
      <strong>{calc ? withUnit(nutr('protein')?.value, 'g', !!nutr('protein')?.complete) : '–'}</strong>
    </div>
    {#if calc?.derived.proteinPerEuro}
      <div>
        <small>Eiweiß pro Euro</small>
        <strong>{qty(calc.derived.proteinPerEuro, 1)} g</strong>
      </div>
    {/if}
  </section>

  {#if calcError}<ErrorNotice error={calcError} />{/if}
  {#if calc && (!calc.completeness.cost || !calc.completeness.requiredNutrition)}
    <div class="notice warn" role="status">
      <div class="stack-s">
        <strong>Daten unvollständig: Werte mit „≥“ sind Mindestwerte.</strong>
        <ul class="issues">
          {#each importantIssues.slice(0, 5) as i, idx (idx)}<li>{prettyIssue(i.message)}</li>{/each}
        </ul>
        {#if canWrite}
          <div class="row">
            <a href="/rezepte/{recipe.id}/bearbeiten">Zutaten prüfen</a>
            <a href="/lebensmittel?unvollstaendig=1">Unvollständige Lebensmittel ergänzen</a>
          </div>
        {/if}
      </div>
    </div>
  {/if}

  <!-- Tabs -->
  <div class="tabs" role="tablist" aria-label="Rezeptbereiche" tabindex="-1" onkeydown={onTabKey}>
    {#each tabs as [id, label] (id)}
      <button role="tab" id="tab-{id}" aria-selected={tab === id} aria-controls="panel-{id}" tabindex={tab === id ? 0 : -1} class:active={tab === id} onclick={() => (tab = id)}>{label}</button>
    {/each}
  </div>

  {#if tab === 'rezept'}
    <div id="panel-rezept" role="tabpanel" aria-labelledby="tab-rezept" class="cols">
      <section class="card stack" aria-labelledby="h-ing">
        <div class="row-between"><h2 id="h-ing">Zutaten</h2><span class="muted small">für {qty(target)} Portionen</span></div>
        {#each groups as g, gi (gi)}
          {#if g.label}<h3 class="grp">{g.label}</h3>{/if}
          <ul class="ings">
            {#each g.items as i (i.id)}
              {@const amt = scaledAmount(i.amount, i.unit, factor)}
              <li>
                <span class="a">{amt ?? ''}</span>
                <span>
                  {i.foodName ?? i.rawText}{#if i.preparation}<span class="muted">, {i.preparation}</span>{/if}
                  {#if !amt}<span class="muted"> · nach Geschmack</span>{/if}
                  {#if i.optional}<span class="badge neutral">optional</span>{/if}
                  {#if !i.foodId && amt}<span class="badge warn" title="Noch keinem Lebensmittel zugeordnet: Kosten und Nährwerte fehlen">nicht zugeordnet</span>{/if}
                </span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="muted">Keine Zutaten.</p>
        {/each}
      </section>

      <section class="card stack" aria-labelledby="h-steps">
        <div class="row-between">
          <h2 id="h-steps">Zubereitung</h2>
          {#if wakeSupported}
            <button class="chip" aria-pressed={wake !== null} onclick={toggleWake}>Bildschirm anlassen</button>
          {/if}
        </div>
        {#if recipe.steps.length > 0}
          <ol class="stepslist">
            {#each recipe.steps as s (s.position)}<li>{s.text}</li>{/each}
          </ol>
        {:else}
          <p class="muted">Keine Schritte erfasst.</p>
        {/if}
        {#if recipe.notes}<div class="notice"><div><strong>Notizen</strong><p>{recipe.notes}</p></div></div>{/if}
        {#if recipe.sourceUrl}<p class="small">Quelle: <a href={recipe.sourceUrl} rel="noopener noreferrer nofollow" target="_blank">{recipe.sourceUrl}</a></p>{/if}
      </section>
    </div>
  {:else if tab === 'kosten'}
    <div id="panel-kosten" role="tabpanel" aria-labelledby="tab-kosten" class="card stack">
      <div class="row-between">
        <h2>Kosten je Zutat</h2>
        <label class="row">
          <span class="small muted">Preisbasis</span>
          <select class="select sel" bind:value={strategy}>
            <option value="">Standard ({STRATEGY_LABELS[(recipe.metrics?.costStrategy ?? 'last_purchase') as CostStrategy]})</option>
            {#each COST_STRATEGIES as s (s)}<option value={s}>{STRATEGY_LABELS[s]}</option>{/each}
          </select>
        </label>
      </div>
      <div class="table-wrap">
        <table class="table small">
          <thead>
            <tr><th>Zutat</th><th class="num">Menge</th><th class="num">Preis pro kg/l</th><th class="num">Kosten</th><th>Preisgrundlage</th></tr>
          </thead>
          <tbody>
            {#each ingredientRows as { ing, res } (ing.id)}
              <tr>
                <td>{ing.foodName ?? ing.rawText}{#if ing.optional} <span class="badge neutral">optional</span>{/if}</td>
                <td class="num">{res?.baseAmount ? `${qty(res.baseAmount, 0)} ${res.baseUnit}` : '–'}</td>
                <td class="num">{res?.unitPriceCentsPerK ? euro(res.unitPriceCentsPerK) : '–'}</td>
                <td class="num">{res?.counted ? (res.costCents !== null ? euro(res.costCents) : '–') : ing.optional ? 'nicht gezählt' : '–'}</td>
                <td>
                  {#if res?.priceBasis}
                    {@const b = res.priceBasis}
                    <span class:est={b.quality === 'estimated'}>
                      {STRATEGY_LABELS[b.applied]}{#if b.observedOn}, {date(b.observedOn)}{/if}{#if b.isOffer} · Angebot{/if}
                    </span>
                    {#if b.quality !== 'current'}<span class="badge warn">{qualityLabel[b.quality]}</span>{/if}
                    {#if b.fellBack}<Info text="Gewünscht war „{STRATEGY_LABELS[b.requested]}“, dafür fehlten Daten." />{/if}
                  {:else if res?.issues.length}
                    <span class="muted">{prettyIssue(res.issues[0]!.message)}</span>
                  {:else}–{/if}
                </td>
              </tr>
            {/each}
          </tbody>
          {#if calc}
            <tfoot>
              <tr>
                <th colspan="3">Summe für {qty(target)} Portionen</th>
                <th class="num">{euro(calc.totals.costCents.value, calc.totals.costCents.complete)}</th>
                <th>{euro(perServing?.costCents.value, perServing?.costCents.complete)} pro Portion</th>
              </tr>
            </tfoot>
          {/if}
        </table>
      </div>
      <p class="small muted">Geschätzte Preise (kursiv markiert) stammen aus einer Referenz oder sind älter. Strategie: {strategyUsed ? STRATEGY_LABELS[strategyUsed] : '–'} · Stand {calc?.asOf ? date(calc.asOf) : '–'}.</p>
    </div>
  {:else}
    <div id="panel-naehrwerte" role="tabpanel" aria-labelledby="tab-naehrwerte" class="cols">
      <div class="card stack">
        <h2>Makronährstoffe pro Portion</h2>
        {#if hasMacros}
          <Chart config={macroChart} label="Verteilung von Eiweiß, Kohlenhydraten und Fett pro Portion" />
        {:else}
          <p class="muted">Noch keine Nährwerte vorhanden.</p>
        {/if}
      </div>
      <div class="card stack">
        <h2>Alle Nährwerte</h2>
        <table class="table small">
          <thead><tr><th>Nährwert</th><th class="num">pro Portion</th><th class="num">gesamt</th></tr></thead>
          <tbody>
            {#each nutrientDefs as d (d.code)}
              {@const one = perServing?.nutrients[d.code]}
              {@const all = calc?.totals.nutrients[d.code]}
              <tr>
                <td>{d.name}</td>
                <td class="num">{one ? withUnit(one.value, d.unit, one.complete, d.unit === 'kcal' ? 0 : 1) : '–'}</td>
                <td class="num">{all ? withUnit(all.value, d.unit, all.complete, d.unit === 'kcal' ? 0 : 1) : '–'}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if calc?.perMember && calc.perMember.length > 0}
        <div class="card stack wide">
          <h2>Pro Haushaltsmitglied <Info text="Portion = Faktor des Mitglieds × eine Standardportion des Rezepts." /></h2>
          <div class="table-wrap">
            <table class="table small">
              <thead>
                <tr><th>Mitglied</th><th class="num">Faktor</th><th class="num">Kosten</th><th class="num">kcal</th><th class="num">Eiweiß</th><th class="num">KH</th><th class="num">Fett</th></tr>
              </thead>
              <tbody>
                {#each calc.perMember as m (m.memberId)}
                  <tr>
                    <td>{calc.memberNames?.[m.memberId] ?? 'Mitglied'}</td>
                    <td class="num">{qty(m.factor, 2)}</td>
                    <td class="num">{euro(m.costCents.value, m.costCents.complete)}</td>
                    <td class="num">{withUnit(m.nutrients.energy_kcal.value, 'kcal', m.nutrients.energy_kcal.complete)}</td>
                    <td class="num">{withUnit(m.nutrients.protein.value, 'g', m.nutrients.protein.complete)}</td>
                    <td class="num">{withUnit(m.nutrients.carbs.value, 'g', m.nutrients.carbs.complete)}</td>
                    <td class="num">{withUnit(m.nutrients.fat.value, 'g', m.nutrients.fat.complete)}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>
      {/if}
    </div>
  {/if}
</article>

<style>
  .meta {
    gap: 8px 14px;
    margin-top: 6px;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4);
    align-items: flex-start;
  }
  .hero {
    width: min(100%, 360px);
    aspect-ratio: 4 / 3;
    object-fit: cover;
    border-radius: var(--radius-l);
    border: 1px solid var(--border);
  }
  .grow {
    flex: 1 1 320px;
  }
  .desc {
    font-size: var(--fs-l);
    line-height: 1.5;
  }
  .stepbtn {
    width: 44px;
    height: 44px;
    font-size: 1.4rem;
    padding: 0;
  }
  .tgt {
    width: 84px;
    text-align: center;
    font-size: var(--fs-l);
    font-weight: 650;
  }
  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: var(--space-4);
  }
  .facts div {
    display: flex;
    flex-direction: column;
  }
  .facts small {
    color: var(--muted);
  }
  .facts strong {
    font-size: var(--fs-xl);
    letter-spacing: -0.02em;
  }
  .issues {
    margin: 0;
    padding-left: 18px;
  }
  .tabs {
    display: flex;
    gap: 4px;
    border-bottom: 1px solid var(--border);
    overflow-x: auto;
  }
  .tabs button {
    background: none;
    border: 0;
    border-bottom: 3px solid transparent;
    padding: 10px 14px;
    font: inherit;
    font-weight: 600;
    color: var(--muted);
    cursor: pointer;
    white-space: nowrap;
  }
  .tabs button.active {
    color: var(--accent);
    border-bottom-color: var(--accent);
  }
  .cols {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
    gap: var(--space-4);
    align-items: start;
  }
  .wide {
    grid-column: 1 / -1;
  }
  .grp {
    color: var(--accent);
    margin-top: 6px;
  }
  .ings {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
    font-size: var(--fs-l);
  }
  .ings li {
    display: grid;
    grid-template-columns: 7.5em 1fr;
    gap: 12px;
  }
  .ings .a {
    font-weight: 650;
    text-align: right;
    white-space: nowrap;
  }
  .stepslist {
    margin: 0;
    padding-left: 1.4em;
    display: flex;
    flex-direction: column;
    gap: 16px;
    font-size: var(--fs-l);
    line-height: 1.6;
  }
  .sel {
    width: auto;
  }
  .est {
    font-style: italic;
  }
  tfoot th {
    background: var(--surface-2);
    font-weight: 700;
    color: var(--text);
  }
</style>
