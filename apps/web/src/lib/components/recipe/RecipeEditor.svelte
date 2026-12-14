<script lang="ts">
  import { beforeNavigate, goto } from '$app/navigation';
  import { onMount, untrack } from 'svelte';
  import type { SplitRecipe } from '@myfood/shared';
  import { api, ApiError, messageOf } from '$lib/api/client';
  import type {
    CalcResponse,
    FoodDetail,
    ParsedLine,
    RecipeDetail,
    ReferenceData,
  } from '$lib/api/types';
  import Dialog from '$lib/components/Dialog.svelte';
  import ErrorNotice from '$lib/components/ErrorNotice.svelte';
  import FoodNameInput from '$lib/components/FoodNameInput.svelte';
  import { inputNumber, parseNumber } from '$lib/format';
  import {
    emptyRow,
    matchStatus,
    rowsFromParsed,
    toPayload,
    type IngredientRow,
  } from '$lib/ingredient-rows';
  import { move } from '$lib/list';
  import { toasts } from '$lib/toast.svelte';
  import { UNITS, UNIT_CODES } from '@myfood/shared';
  import LivePanel from './LivePanel.svelte';

  let {
    recipe,
    reference,
    draft = null,
  }: { recipe: RecipeDetail | null; reference: ReferenceData; draft?: SplitRecipe | null } = $props();

  // ------------------------------------------------------------ Zustand
  const r0 = untrack(() => recipe);
  const d0 = untrack(() => draft);
  let name = $state(r0?.name ?? d0?.title ?? '');
  let description = $state(r0?.description ?? '');
  let servings = $state(inputNumber(r0?.servings ?? d0?.servings ?? 4));
  let prepMinutes = $state(r0?.prepMinutes?.toString() ?? '');
  let totalMinutes = $state(r0?.totalMinutes?.toString() ?? '');
  let difficulty = $state(r0?.difficulty?.toString() ?? '');
  let isFavorite = $state(r0?.isFavorite ?? false);
  let notes = $state(r0?.notes ?? '');
  let sourceUrl = $state(r0?.sourceUrl ?? '');
  let categoryIds = $state<string[]>(r0?.categories.map((c) => c.id) ?? []);
  let tags = $state<string[]>(r0?.tags ?? []);
  let tagInput = $state('');
  let steps = $state<{ key: number; text: string }[]>(
    (r0?.steps ?? (d0?.steps ?? []).map((text) => ({ text }))).map((s, i) => ({
      key: i + 1,
      text: s.text,
    })),
  );
  let stepKey = untrack(() => steps.length + 1);
  let rows = $state<IngredientRow[]>(
    (r0?.ingredients ?? []).map((i) => ({
      ...emptyRow(),
      rawText: i.rawText,
      dirty: false,
      groupLabel: i.groupLabel,
      amount: inputNumber(i.amount),
      unit: i.unit ?? '',
      name: i.foodName ?? stripAmount(i.rawText),
      preparation: i.preparation ?? '',
      optional: i.optional,
      foodId: i.foodId,
      foodName: i.foodName,
      confirmed: i.foodId !== null,
    })),
  );
  let pasteText = $state(d0?.ingredients.join('\n') ?? '');
  let pendingImage = $state<File | null>(null);
  let removeImage = $state(false);

  let busy = $state(false);
  let parsing = $state(false);
  let error = $state<unknown>(null);
  let fieldErrors = $state<Record<string, string>>({});
  let rowErrors = $state<Record<number, string>>({});
  let saved = $state(false);

  /** Beim Bearbeiten ohne Zuordnung: Name aus dem Originaltext ableiten (Menge und Einheit entfernen). */
  function stripAmount(raw: string): string {
    return raw.replace(/^[\d\s.,/½¼¾⅓⅔-]+\s*(?:[a-zA-ZäöüÄÖÜ]{1,10}\.?\s+)?/, '').trim() || raw;
  }

  // ------------------------------------------------------------ Zutaten erkennen
  async function parseLines() {
    const lines = pasteText.split('\n').map((l) => l.trim());
    if (lines.every((l) => !l)) return;
    parsing = true;
    error = null;
    try {
      let res = await api.post<{ lines: ParsedLine[] }>('/ingredients/parse', { lines });
      // „Salz und Pfeffer“ → zwei Zeilen
      const withParts = res.lines.filter((l) => l.kind === 'ingredient' && l.parts.length > 0);
      if (withParts.length > 0) {
        const partTexts = withParts.flatMap((l) => l.parts);
        const sub = await api.post<{ lines: ParsedLine[] }>('/ingredients/parse', { lines: partTexts });
        let at = 0;
        const merged: ParsedLine[] = [];
        for (const l of res.lines) {
          if (l.kind === 'ingredient' && l.parts.length > 0) {
            merged.push(...sub.lines.slice(at, at + l.parts.length).map((p) => ({ ...p, optional: l.optional || p.optional })));
            at += l.parts.length;
          } else merged.push(l);
        }
        res = { lines: merged };
      }
      const parsed = rowsFromParsed(res.lines);
      rows = [...rows, ...parsed];
      pasteText = '';
      const unknown = parsed.filter((p) => matchStatus(p) !== 'sure').length;
      toasts.show(
        `${parsed.length} Zutaten erkannt${unknown > 0 ? ` – ${unknown} bitte prüfen` : ''}.`,
      );
    } catch (err) {
      error = err;
    } finally {
      parsing = false;
    }
  }

  onMount(() => {
    if (d0 && d0.ingredients.length > 0) void parseLines();
  });

  const sure = $derived(rows.filter((r) => matchStatus(r) === 'sure').length);
  const open = $derived(rows.filter((r) => ['check', 'unknown'].includes(matchStatus(r))).length);

  // ------------------------------------------------------------ Zuordnung
  let pickFor = $state<IngredientRow | null>(null);
  let creating = $state(false);
  let createRow = $state<IngredientRow | null>(null);
  let newFood = $state({ name: '', categoryId: '', baseUnit: 'g' as 'g' | 'ml' });
  let newFoodError = $state<unknown>(null);

  async function assign(row: IngredientRow, foodId: string, foodName: string) {
    row.foodId = foodId;
    row.foodName = foodName;
    row.confirmed = true;
    pickFor = null;
    // Die Zuordnung merkt sich das Backend als Alias („lernt mit“)
    if (row.name.trim() && row.name.trim().toLowerCase() !== foodName.toLowerCase()) {
      api.post('/ingredients/learn', { term: row.name.trim(), foodId }).catch(() => undefined);
    }
  }

  function unassign(row: IngredientRow) {
    row.foodId = null;
    row.foodName = null;
    row.confirmed = false;
  }

  function startCreate(row: IngredientRow) {
    newFood = { name: row.name.trim(), categoryId: '', baseUnit: row.unit === 'ml' || row.unit === 'l' || row.unit === 'el' || row.unit === 'tl' ? 'ml' : 'g' };
    newFoodError = null;
    createRow = row;
    creating = true;
  }

  async function createFood(e: SubmitEvent) {
    e.preventDefault();
    const target = createRow;
    if (!target) return;
    try {
      const food = await api.post<FoodDetail>('/foods', {
        name: newFood.name,
        categoryId: newFood.categoryId || null,
        baseUnit: newFood.baseUnit,
      });
      creating = false;
      await assign(target, food.id, food.name);
      toasts.show(`„${food.name}“ angelegt. Nährwerte und Preis kannst du später unter Lebensmittel ergänzen.`);
    } catch (err) {
      newFoodError = err;
    }
  }

  // ------------------------------------------------------------ Zeilen und Schritte
  const unitOptions = UNIT_CODES.map((u) => ({ code: u, label: UNITS[u].label }));
  function markDirty(row: IngredientRow) {
    row.dirty = true;
  }
  function addRow() {
    rows.push(emptyRow());
  }

  function addTag() {
    for (const t of tagInput.split(',').map((x) => x.trim()).filter(Boolean)) {
      if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
    }
    tagInput = '';
  }

  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);
  function dropStep(to: number) {
    if (dragFrom !== null) steps = move(steps, dragFrom, to);
    dragFrom = dragOver = null;
  }

  // ------------------------------------------------------------ Speichern
  /** Baut den Request-Body. Rein berechnend: Zeilenfehler kommen zurück statt gesetzt zu werden (wichtig innerhalb von $derived). */
  function buildBody() {
    const errors: Record<number, string> = {};
    const ingredients = [];
    for (const row of rows) {
      if (!row.name.trim() && !row.amount.trim() && !row.rawText.trim()) continue;
      const res = toPayload(row);
      if ('error' in res) errors[row.key] = res.error;
      else ingredients.push(res.payload);
    }
    const num = (s: string) => (s.trim() === '' ? null : Number(s));
    return {
      body: {
        name,
        description: description.trim() || null,
        servings: parseNumber(servings) ?? 0,
        prepMinutes: num(prepMinutes),
        totalMinutes: num(totalMinutes),
        difficulty: num(difficulty),
        isFavorite,
        notes: notes.trim() || null,
        sourceUrl: sourceUrl.trim() || null,
        categoryIds,
        tags,
        ingredients,
        steps: steps.map((s) => s.text.trim()).filter(Boolean),
      },
      valid: Object.keys(errors).length === 0,
      errors,
    };
  }

  const snapshot = $derived(JSON.stringify(buildBody().body) + (pendingImage?.name ?? '') + removeImage);
  const initial = untrack(() => snapshot);
  const dirty = $derived(!saved && snapshot !== initial);

  beforeNavigate((nav) => {
    if (dirty && !confirm('Ungespeicherte Änderungen verwerfen?')) nav.cancel();
  });

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = null;
    fieldErrors = {};
    const { body, valid, errors } = buildBody();
    rowErrors = errors;
    if (!valid) {
      error = new Error('Bitte korrigiere die markierten Zutaten.');
      return;
    }
    busy = true;
    try {
      const res = recipe
        ? await api.put<RecipeDetail>(`/recipes/${recipe.id}`, body)
        : await api.post<RecipeDetail>('/recipes', body);
      if (pendingImage) {
        await api.upload(`/recipes/${res.id}/image`, pendingImage).catch((err) => {
          toasts.show(`Rezept gespeichert, das Bild nicht: ${messageOf(err)}`, 'error');
        });
      } else if (removeImage && recipe?.image) {
        await api.delete(`/recipes/${res.id}/image`).catch(() => undefined);
      }
      saved = true;
      toasts.show(recipe ? 'Rezept gespeichert.' : 'Rezept angelegt.');
      await goto(`/rezepte/${res.id}`);
    } catch (err) {
      error = err;
      if (err instanceof ApiError) fieldErrors = err.fieldErrors;
    } finally {
      busy = false;
    }
  }

  // ------------------------------------------------------------ Live-Kennzahlen
  let live = $state<CalcResponse | null>(null);
  let liveError = $state(false);
  let liveBusy = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  const liveKey = $derived(
    JSON.stringify({
      s: servings,
      i: rows.map((r) => [r.foodId, r.amount, r.unit, r.optional, r.name]),
    }),
  );

  $effect(() => {
    void liveKey;
    clearTimeout(timer);
    const s = parseNumber(servings);
    if (!s || s <= 0) return;
    timer = setTimeout(async () => {
      const mine = ++seq;
      const ingredients = rows
        .filter((r) => r.name.trim() || r.amount.trim())
        .map(toPayload)
        .flatMap((p) => ('payload' in p ? [p.payload] : []));
      liveBusy = true;
      try {
        const res = await api.post<CalcResponse>('/recipes/preview', { servings: s, ingredients });
        if (mine !== seq) return;
        live = res;
        liveError = false;
      } catch {
        if (mine === seq) liveError = true;
      } finally {
        if (mine === seq) liveBusy = false;
      }
    }, 600);
    return () => clearTimeout(timer);
  });

  const imageUrl = $derived(
    pendingImage ? URL.createObjectURL(pendingImage) : removeImage ? null : (recipe?.image?.thumbUrl ?? null),
  );
</script>

<form class="layout" onsubmit={save}>
  <div class="stack main">
    <header class="row-between">
      <div class="page-head">
        <h1>{recipe ? 'Rezept bearbeiten' : 'Neues Rezept'}</h1>
        <p>Zutaten einfügen, prüfen, speichern.</p>
      </div>
      <div class="row">
        <a class="btn" href={recipe ? `/rezepte/${recipe.id}` : '/rezepte'}>Abbrechen</a>
        <button class="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Speichern …' : 'Speichern'}</button>
      </div>
    </header>

    {#if error}<ErrorNotice {error} />{/if}

    <section class="card stack" aria-labelledby="h-base">
      <h2 id="h-base">Stammdaten</h2>
      <label class="field">
        Name
        <input class="input" required maxlength="200" bind:value={name} aria-invalid={!!fieldErrors.name} />
        {#if fieldErrors.name}<span class="field-error">{fieldErrors.name}</span>{/if}
      </label>
      <label class="field">
        Beschreibung
        <textarea class="textarea" maxlength="5000" bind:value={description}></textarea>
      </label>
      <div class="three">
        <label class="field">
          Portionen
          <input class="input" required inputmode="decimal" bind:value={servings} aria-invalid={!!fieldErrors.servings} />
          <span class="hint">Für so viele Portionen sind die Mengen geschrieben.</span>
        </label>
        <label class="field">
          Aktive Zeit (min)
          <input class="input" type="number" min="0" bind:value={prepMinutes} />
        </label>
        <label class="field">
          Gesamtzeit (min)
          <input class="input" type="number" min="0" bind:value={totalMinutes} />
        </label>
        <label class="field">
          Schwierigkeit
          <select class="select" bind:value={difficulty}>
            <option value="">–</option>
            <option value="1">einfach</option>
            <option value="2">mittel</option>
            <option value="3">anspruchsvoll</option>
          </select>
        </label>
      </div>
      <fieldset class="cats">
        <legend class="small muted">Kategorien</legend>
        {#each reference.recipeCategories as c (c.id)}
          <button type="button" class="chip" aria-pressed={categoryIds.includes(c.id)} onclick={() => (categoryIds = categoryIds.includes(c.id) ? categoryIds.filter((x) => x !== c.id) : [...categoryIds, c.id])}>{c.name}</button>
        {/each}
      </fieldset>
      <div class="stack-s">
        <label class="field" for="tag-input">Tags</label>
        <div class="row">
          {#each tags as t (t)}
            <span class="badge neutral">{t} <button type="button" class="x" aria-label="Tag {t} entfernen" onclick={() => (tags = tags.filter((x) => x !== t))}>✕</button></span>
          {/each}
          <input id="tag-input" class="input tag" placeholder="Tag + Enter" maxlength="40" bind:value={tagInput}
            onkeydown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } }} onblur={addTag} />
        </div>
      </div>
      <label class="check"><input type="checkbox" bind:checked={isFavorite} /> Favorit</label>
    </section>

    <section class="card stack" aria-labelledby="h-ing">
      <div class="row-between">
        <h2 id="h-ing">Zutaten</h2>
        {#if rows.length > 0}
          <span class="small muted">{sure} zugeordnet{#if open}, <strong class="warn-text">{open} offen</strong>{/if}</span>
        {/if}
      </div>

      <div class="stack-s">
        <label class="field" for="paste">Zutaten einfügen (eine pro Zeile)</label>
        <textarea id="paste" class="textarea" rows="5" placeholder={'250 g Magerquark\n2 EL Olivenöl\n1 Zwiebel, gewürfelt\nSalz und Pfeffer'} bind:value={pasteText}></textarea>
        <div><button type="button" class="btn" onclick={parseLines} disabled={parsing || !pasteText.trim()}>{parsing ? 'Erkenne …' : 'Zutaten erkennen'}</button></div>
      </div>

      {#if rows.length > 0}
        <ul class="rows">
          {#each rows as row, i (row.key)}
            {@const status = matchStatus(row)}
            <li class="ing" class:err={rowErrors[row.key]}>
              {#if row.groupLabel !== null && (i === 0 || rows[i - 1]?.groupLabel !== row.groupLabel)}
                <div class="group">{row.groupLabel}</div>
              {/if}
              <div class="line">
                <input class="input amt" inputmode="decimal" aria-label="Menge" placeholder="Menge" bind:value={row.amount} oninput={() => markDirty(row)} />
                <select class="select unit" aria-label="Einheit" bind:value={row.unit} onchange={() => markDirty(row)}>
                  <option value="">–</option>
                  {#each unitOptions as u (u.code)}<option value={u.code}>{u.label}</option>{/each}
                </select>
                <input class="input nm" aria-label="Zutat" placeholder="Zutat" bind:value={row.name} oninput={() => markDirty(row)} />
                <button type="button" class="match {status}" onclick={() => (pickFor = row)} aria-label="Lebensmittel zuordnen für {row.name}">
                  {#if status === 'sure'}✓ {row.foodName}{:else if status === 'check'}? Bitte prüfen{:else if status === 'unknown'}✕ Unbekannt{:else}Zuordnen{/if}
                </button>
              </div>
              <div class="line sub">
                <input class="input prep" aria-label="Zusatz" placeholder="Zusatz, z. B. gewürfelt" bind:value={row.preparation} oninput={() => markDirty(row)} />
                <label class="check small"><input type="checkbox" bind:checked={row.optional} /> optional</label>
                <span class="grow"></span>
                <button type="button" class="btn btn-ghost btn-s" aria-label="Nach oben" disabled={i === 0} onclick={() => (rows = move(rows, i, i - 1))}>↑</button>
                <button type="button" class="btn btn-ghost btn-s" aria-label="Nach unten" disabled={i === rows.length - 1} onclick={() => (rows = move(rows, i, i + 1))}>↓</button>
                <button type="button" class="btn btn-ghost btn-s" aria-label="Zeile entfernen" onclick={() => (rows = rows.filter((x) => x.key !== row.key))}>✕</button>
              </div>
              {#if rowErrors[row.key]}<span class="field-error">{rowErrors[row.key]}</span>{/if}
              {#if row.rawText && !row.dirty && row.rawText !== row.name}<span class="small muted">Original: {row.rawText}</span>{/if}
            </li>
          {/each}
        </ul>
      {/if}
      <div><button type="button" class="btn btn-s" onclick={addRow}>+ Zeile</button></div>
    </section>

    <section class="card stack" aria-labelledby="h-steps">
      <h2 id="h-steps">Zubereitung</h2>
      <ol class="steps">
        {#each steps as s, i (s.key)}
          <li
            class:over={dragOver === i && dragFrom !== null && dragFrom !== i}
            ondragover={(e) => { e.preventDefault(); dragOver = i; }}
            ondrop={(e) => { e.preventDefault(); dropStep(i); }}
          >
            <span class="grip" draggable="true" role="img" aria-label="Zum Sortieren ziehen" ondragstart={() => (dragFrom = i)} ondragend={() => (dragFrom = dragOver = null)}>⋮⋮</span>
            <span class="n">{i + 1}</span>
            <textarea class="textarea" rows="2" aria-label="Schritt {i + 1}" bind:value={s.text}></textarea>
            <div class="col">
              <button type="button" class="btn btn-ghost btn-s" aria-label="Schritt nach oben" disabled={i === 0} onclick={() => (steps = move(steps, i, i - 1))}>↑</button>
              <button type="button" class="btn btn-ghost btn-s" aria-label="Schritt nach unten" disabled={i === steps.length - 1} onclick={() => (steps = move(steps, i, i + 1))}>↓</button>
              <button type="button" class="btn btn-ghost btn-s" aria-label="Schritt entfernen" onclick={() => (steps = steps.filter((x) => x.key !== s.key))}>✕</button>
            </div>
          </li>
        {/each}
      </ol>
      <div><button type="button" class="btn btn-s" onclick={() => steps.push({ key: stepKey++, text: '' })}>+ Schritt</button></div>
    </section>

    <section class="card stack" aria-labelledby="h-more">
      <h2 id="h-more">Mehr</h2>
      <div class="two">
        <label class="field">
          Quelle (Adresse)
          <input class="input" type="url" placeholder="https://…" bind:value={sourceUrl} aria-invalid={!!fieldErrors.sourceUrl} />
          {#if fieldErrors.sourceUrl}<span class="field-error">{fieldErrors.sourceUrl}</span>{/if}
        </label>
        <label class="field">
          Bild (JPEG, PNG oder WebP, max. 10 MB)
          <input class="input" type="file" accept="image/jpeg,image/png,image/webp" onchange={(e) => { pendingImage = e.currentTarget.files?.[0] ?? null; removeImage = false; }} />
        </label>
      </div>
      {#if imageUrl}
        <div class="row">
          <img class="thumb" src={imageUrl} alt="Vorschau des Rezeptbilds" />
          <button type="button" class="btn btn-s" onclick={() => { pendingImage = null; removeImage = true; }}>Bild entfernen</button>
        </div>
      {/if}
      <label class="field">
        Notizen
        <textarea class="textarea" maxlength="5000" bind:value={notes}></textarea>
      </label>
    </section>
  </div>

  <aside class="side">
    <LivePanel {live} busy={liveBusy} failed={liveError} />
  </aside>
</form>

<Dialog open={pickFor !== null && !creating} title="Lebensmittel zuordnen" onclose={() => {
    if (!creating) pickFor = null;
  }}>
  {#if pickFor}
    {@const row = pickFor}
    <p class="muted">Zutat: <strong>{row.name || row.rawText}</strong></p>
    {#if row.foodId}
      <div class="notice">Zugeordnet: <strong>{row.foodName}</strong> <button type="button" class="btn btn-s" onclick={() => { unassign(row); }}>Zuordnung lösen</button></div>
    {/if}
    {#if row.candidates.length > 0}
      <div class="stack-s">
        <h3>Vorschläge</h3>
        {#each row.candidates as c (c.foodId)}
          <button type="button" class="btn cand" onclick={() => assign(row, c.foodId, c.name)}>
            <span>{c.name}{#if c.matchedAlias}<span class="muted small"> · {c.matchedAlias}</span>{/if}</span>
            <span class="muted small">{Math.round(c.score * 100)} %</span>
          </button>
        {/each}
      </div>
    {/if}
    <FoodNameInput id="pick-food" label="Anderes Lebensmittel suchen" onselect={(h) => assign(row, h.id, h.name)} />
    <div class="row">
      <button type="button" class="btn btn-primary" onclick={() => startCreate(row)}>+ „{row.name || 'Neues Lebensmittel'}“ neu anlegen</button>
      <button type="button" class="btn" onclick={() => (pickFor = null)}>Schließen</button>
    </div>
  {/if}
</Dialog>

<Dialog bind:open={creating} title="Lebensmittel neu anlegen">
  <form class="stack" onsubmit={createFood}>
    {#if newFoodError}<ErrorNotice error={newFoodError} />{/if}
    <label class="field">Name <input class="input" required maxlength="120" bind:value={newFood.name} /></label>
    <label class="field">
      Kategorie
      <select class="select" bind:value={newFood.categoryId}>
        <option value="">Keine</option>
        {#each reference.foodCategories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
      </select>
    </label>
    <label class="field">
      Bezugsgröße
      <select class="select" bind:value={newFood.baseUnit}>
        <option value="g">Gramm</option>
        <option value="ml">Milliliter</option>
      </select>
    </label>
    <p class="small muted">Nährwerte und Preis ergänzt du später unter „Lebensmittel“. Bis dahin gilt das Rezept als unvollständig.</p>
    <div class="row">
      <button class="btn btn-primary" type="submit">Anlegen und zuordnen</button>
      <button class="btn" type="button" onclick={() => (creating = false)}>Abbrechen</button>
    </div>
  </form>
</Dialog>

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 320px;
    gap: var(--space-5);
    align-items: start;
  }
  .side {
    position: sticky;
    top: 16px;
  }
  @media (max-width: 1100px) {
    .layout {
      grid-template-columns: minmax(0, 1fr);
    }
    .side {
      position: static;
      order: -1;
    }
  }
  .three {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: var(--space-3);
  }
  .two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: var(--space-3);
  }
  .cats {
    border: 0;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .cats legend {
    margin-bottom: 6px;
  }
  .tag {
    width: 160px;
  }
  .check {
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
  .x {
    background: none;
    border: 0;
    cursor: pointer;
    color: inherit;
    padding: 0 0 0 4px;
  }
  .warn-text {
    color: var(--warn);
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .ing {
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    background: var(--surface-2);
  }
  .ing.err {
    border-color: var(--danger);
  }
  .group {
    font-size: var(--fs-s);
    font-weight: 650;
    color: var(--accent);
  }
  .line {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .amt {
    width: 84px;
  }
  .unit {
    width: 112px;
  }
  .nm {
    flex: 1 1 160px;
    min-width: 0;
  }
  .prep {
    flex: 1 1 180px;
    min-width: 0;
  }
  .match {
    border: 1px solid var(--border-strong);
    border-radius: 99px;
    padding: 6px 12px;
    font: inherit;
    font-size: var(--fs-s);
    font-weight: 600;
    cursor: pointer;
    max-width: 100%;
  }
  .match.sure {
    background: var(--accent-soft);
    color: var(--accent);
    border-color: transparent;
  }
  .match.check {
    background: var(--warn-soft);
    color: var(--warn);
    border-color: transparent;
  }
  .match.unknown {
    background: var(--danger-soft);
    color: var(--danger);
    border-color: transparent;
  }
  .match.none {
    background: var(--surface);
    color: var(--muted);
  }
  .steps {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .steps li {
    display: grid;
    grid-template-columns: auto auto 1fr auto;
    gap: 8px;
    align-items: start;
    padding: 6px;
    border-radius: var(--radius-m);
    border: 1px dashed transparent;
  }
  .steps li.over {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .grip {
    cursor: grab;
    color: var(--muted);
    padding: 8px 2px;
    user-select: none;
  }
  .n {
    font-weight: 700;
    color: var(--accent);
    padding-top: 8px;
    min-width: 1.4em;
  }
  .col {
    display: flex;
    flex-direction: column;
  }
  .thumb {
    width: 120px;
    height: 90px;
    object-fit: cover;
    border-radius: var(--radius-m);
    border: 1px solid var(--border);
  }
  .cand {
    justify-content: space-between;
    width: 100%;
  }
</style>
