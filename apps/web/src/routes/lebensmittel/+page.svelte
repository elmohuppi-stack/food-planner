<script lang="ts">
  import { untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { page as pageState } from '$app/state';
  import { api, messageOf } from '$lib/api/client';
  import { DIET_LABELS } from '$lib/api/types';
  import Dialog from '$lib/components/Dialog.svelte';
  import ErrorNotice from '$lib/components/ErrorNotice.svelte';
  import Pagination from '$lib/components/Pagination.svelte';
  import { toasts } from '$lib/toast.svelte';
  import { DIET_FLAGS } from '@myfood/shared';

  let { data } = $props();
  const canWrite = $derived(data.me?.user.role !== 'viewer');

  // Startwert nur beim Laden der Seite
  let search = $state(untrack(() => data.filters.q));
  let timer: ReturnType<typeof setTimeout> | undefined;

  function link(next: Partial<{ q: string; kategorie: string; unvollstaendig: boolean; seite: number }>) {
    const p = new URLSearchParams(pageState.url.search);
    for (const [k, v] of Object.entries(next)) {
      if (v === '' || v === false || v === undefined || v === 1) p.delete(k);
      else p.set(k, String(v === true ? 1 : v));
    }
    if (!('seite' in next)) p.delete('seite');
    const qs = p.toString();
    return `/lebensmittel${qs ? `?${qs}` : ''}`;
  }

  function onSearch() {
    clearTimeout(timer);
    timer = setTimeout(() => goto(link({ q: search.trim() }), { reset: false, replace: true }), 300);
  }

  // ---- Neues Lebensmittel
  let creating = $state(false);
  let form = $state({ name: '', categoryId: '', baseUnit: 'g' as 'g' | 'ml' });
  let busy = $state(false);
  let error = $state<unknown>(null);
  let fieldErrors = $state<Record<string, string>>({});

  async function create(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = null;
    fieldErrors = {};
    try {
      const food = await api.post<{ id: string }>('/foods', {
        name: form.name,
        categoryId: form.categoryId || null,
        baseUnit: form.baseUnit,
      });
      toasts.show('Lebensmittel angelegt. Ergänze jetzt Nährwerte und Preis.');
      await goto(`/lebensmittel/${food.id}`);
    } catch (err) {
      error = err;
      fieldErrors = (err as { fieldErrors?: Record<string, string> }).fieldErrors ?? {};
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Lebensmittel – MyFood</title></svelte:head>

<div class="stack">
  <header class="row-between">
    <div class="page-head">
      <h1>Lebensmittel</h1>
      <p>{data.list.total} Einträge</p>
    </div>
    {#if canWrite}
      <button class="btn btn-primary" onclick={() => ((creating = true), (form = { name: '', categoryId: '', baseUnit: 'g' }))}>+ Neues Lebensmittel</button>
    {/if}
  </header>

  <section class="card stack" aria-label="Filter">
    <label class="sr-only" for="q">Lebensmittel suchen</label>
    <input id="q" class="input search" type="search" placeholder="Lebensmittel suchen …" bind:value={search} oninput={onSearch} />
    <div class="row">
      <label class="row sel">
        <span class="small muted">Kategorie</span>
        <select class="select" value={data.filters.category} onchange={(e) => goto(link({ kategorie: e.currentTarget.value }))}>
          <option value="">Alle</option>
          {#each data.reference?.foodCategories ?? [] as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
        </select>
      </label>
      <button class="chip" aria-pressed={data.filters.incomplete} onclick={() => goto(link({ unvollstaendig: !data.filters.incomplete }))}>
        Nur unvollständige
      </button>
    </div>
  </section>

  {#if data.list.items.length === 0}
    <div class="card empty">
      {#if data.filters.q || data.filters.category || data.filters.incomplete}
        Keine Lebensmittel für diese Filter. <a href="/lebensmittel">Filter zurücksetzen</a>
      {:else}
        Noch keine Lebensmittel. Lege das erste an – oder importiere später den BLS-Grundbestand.
      {/if}
    </div>
  {:else}
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr><th>Name</th><th>Kategorie</th><th>Ernährung</th><th>Daten</th></tr>
        </thead>
        <tbody>
          {#each data.list.items as f (f.id)}
            <tr>
              <td>
                <a href="/lebensmittel/{f.id}"><strong>{f.name}</strong></a>
                {#if f.isGlobal}<span class="badge neutral" title="Gemeinsamer Stammdatensatz (nur lesbar)">BLS</span>{/if}
              </td>
              <td class="muted">{f.categoryName ?? '–'}</td>
              <td>
                {#each DIET_FLAGS.filter((d) => f.dietFlags.includes(d)) as d (d)}<span class="badge neutral">{DIET_LABELS[d]}</span>{' '}{/each}
              </td>
              <td>
                {#if !f.hasNutrients}<span class="badge warn">Nährwerte fehlen</span>{/if}
                {#if !f.hasPrice}<span class="badge warn">Preis fehlt</span>{/if}
                {#if f.hasNutrients && f.hasPrice}<span class="badge">vollständig</span>{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <Pagination page={data.list.page} pageSize={data.list.pageSize} total={data.list.total} href={(p) => link({ seite: p })} />
  {/if}
</div>

<Dialog bind:open={creating} title="Neues Lebensmittel">
  <form class="stack" onsubmit={create}>
    {#if error && Object.keys(fieldErrors).length === 0}<ErrorNotice {error} />{/if}
    <label class="field">
      Name
      <input class="input" required maxlength="120" bind:value={form.name} aria-invalid={!!fieldErrors.name} />
      {#if fieldErrors.name}<span class="field-error">{fieldErrors.name}</span>{/if}
    </label>
    <label class="field">
      Kategorie
      <select class="select" bind:value={form.categoryId}>
        <option value="">Keine</option>
        {#each data.reference?.foodCategories ?? [] as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
      </select>
    </label>
    <label class="field">
      Bezugsgröße
      <select class="select" bind:value={form.baseUnit}>
        <option value="g">Gramm (feste Lebensmittel)</option>
        <option value="ml">Milliliter (Flüssigkeiten)</option>
      </select>
      <span class="hint">Nährwerte und Preise beziehen sich später auf 100 g bzw. 100 ml und auf kg bzw. l.</span>
    </label>
    <div class="row">
      <button class="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Speichern …' : 'Anlegen'}</button>
      <button class="btn" type="button" onclick={() => (creating = false)}>Abbrechen</button>
    </div>
  </form>
</Dialog>

<style>
  .search {
    max-width: 420px;
  }
  .sel .select {
    width: auto;
  }
</style>
