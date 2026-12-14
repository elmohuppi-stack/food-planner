<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import { api, ApiError, messageOf } from '$lib/api/client';
  import {
    DIET_LABELS,
    PRICE_KIND_LABELS,
    SOURCE_LABELS,
    type ExternalProduct,
    type Product,
  } from '$lib/api/types';
  import Dialog from '$lib/components/Dialog.svelte';
  import ErrorNotice from '$lib/components/ErrorNotice.svelte';
  import Info from '$lib/components/Info.svelte';
  import PriceChart from '$lib/components/PriceChart.svelte';
  import { date, euro, eurosToCents, fixed, inputNumber, parseNumber, qty } from '$lib/format';
  import { toasts } from '$lib/toast.svelte';
  import { DIET_FLAGS, UNITS, UNIT_CODES, type NutrientCode, type UnitCode } from '@myfood/shared';

  let { data } = $props();
  const food = $derived(data.food);
  const canWrite = $derived(data.me?.user.role !== 'viewer');
  const editable = $derived(canWrite && !food.isGlobal);
  const nutrientDefs = $derived(data.reference?.nutrients ?? []);
  const unitLabel = $derived(food.baseUnit === 'ml' ? 'ml' : 'g');
  const kgLabel = $derived(food.baseUnit === 'ml' ? 'l' : 'kg');

  let error = $state<unknown>(null);
  let busy = $state(false);

  /** Führt eine Änderung aus, lädt die Seite neu und meldet Erfolg oder Fehler. */
  async function run(action: () => Promise<unknown>, ok: string): Promise<boolean> {
    busy = true;
    error = null;
    try {
      await action();
      await invalidateAll();
      toasts.show(ok);
      return true;
    } catch (err) {
      error = err;
      toasts.show(messageOf(err), 'error');
      return false;
    } finally {
      busy = false;
    }
  }

  // ---------------------------------------------------------------- Stammdaten
  let master = $state({
    name: '',
    categoryId: '',
    densityGPerMl: '',
    dietFlags: [] as string[],
    referencePrice: '',
    isBasic: false,
    notes: '',
  });
  let masterErrors = $state<Record<string, string>>({});
  $effect(() => {
    master = {
      name: food.name,
      categoryId: food.category?.id ?? '',
      densityGPerMl: inputNumber(food.densityGPerMl),
      dietFlags: [...food.dietFlags],
      referencePrice:
        food.referencePriceCentsPerK === null ? '' : inputNumber(Number(food.referencePriceCentsPerK) / 100),
      isBasic: food.isBasic,
      notes: food.notes ?? '',
    };
  });

  async function saveMaster(e: SubmitEvent) {
    e.preventDefault();
    masterErrors = {};
    const density = master.densityGPerMl.trim() === '' ? null : parseNumber(master.densityGPerMl);
    const refCents = master.referencePrice.trim() === '' ? null : eurosToCents(master.referencePrice);
    if (density !== null && (density <= 0 || master.densityGPerMl.trim() === '')) masterErrors.densityGPerMl = 'Ungültige Dichte.';
    if (master.densityGPerMl.trim() !== '' && density === null) masterErrors.densityGPerMl = 'Bitte eine Zahl angeben.';
    if (master.referencePrice.trim() !== '' && refCents === null) masterErrors.referencePrice = 'Bitte einen Betrag angeben.';
    if (Object.keys(masterErrors).length > 0) return;
    const ok = await run(
      () =>
        api.patch(`/foods/${food.id}`, {
          name: master.name,
          categoryId: master.categoryId || null,
          densityGPerMl: density,
          dietFlags: master.dietFlags,
          referencePriceCentsPerK: refCents === null ? null : String(refCents),
          isBasic: master.isBasic,
          notes: master.notes.trim() || null,
        }),
      'Stammdaten gespeichert.',
    );
    if (!ok && error instanceof ApiError) masterErrors = error.fieldErrors;
  }

  async function removeFood() {
    if (!confirm(`„${food.name}“ wirklich löschen?`)) return;
    if (await run(() => api.delete(`/foods/${food.id}`), 'Lebensmittel gelöscht.')) await goto('/lebensmittel');
  }

  // ---------------------------------------------------------------- Nährwerte
  let nutrientInput = $state<Record<string, string>>({});
  let nutrientErrors = $state<Record<string, string>>({});
  $effect(() => {
    const next: Record<string, string> = {};
    for (const n of food.nutrients) if (n.source === 'manual') next[n.code] = inputNumber(n.per100);
    nutrientInput = next;
  });
  const effectiveNutrients = $derived(new Map(food.nutrients.filter((n) => n.effective).map((n) => [n.code, n])));

  async function saveNutrients(e: SubmitEvent) {
    e.preventDefault();
    nutrientErrors = {};
    const values: Partial<Record<NutrientCode, number>> = {};
    for (const def of nutrientDefs) {
      const text = (nutrientInput[def.code] ?? '').trim();
      if (text === '') continue;
      const n = parseNumber(text);
      if (n === null || n < 0) nutrientErrors[def.code] = 'Ungültig';
      else values[def.code] = n;
    }
    if (Object.keys(nutrientErrors).length > 0) return;
    await run(() => api.put(`/foods/${food.id}/nutrients`, { values }), 'Nährwerte gespeichert.');
  }

  // ---------------------------------------------------------------- Umrechnungen
  let conversions = $state<{ unit: UnitCode; baseAmount: string }[]>([]);
  let convError = $state('');
  $effect(() => {
    conversions = food.conversions.map((c) => ({ unit: c.unit, baseAmount: inputNumber(c.baseAmount) }));
  });
  /** Einheiten, die eine Umrechnung brauchen: nicht physikalisch fest (außer Stück) */
  const convertibleUnits = UNIT_CODES.filter((u) => UNITS[u].kind !== 'fixed' || UNITS[u].dimension === 'count');
  const freeUnits = $derived(convertibleUnits.filter((u) => !conversions.some((c) => c.unit === u)));

  async function saveConversions(e: SubmitEvent) {
    e.preventDefault();
    convError = '';
    const list: { unit: UnitCode; baseAmount: number }[] = [];
    for (const c of conversions) {
      const n = parseNumber(c.baseAmount);
      if (n === null || n <= 0) {
        convError = `Bitte für „${UNITS[c.unit].label}“ eine Menge größer 0 angeben.`;
        return;
      }
      list.push({ unit: c.unit, baseAmount: n });
    }
    await run(() => api.put(`/foods/${food.id}/conversions`, { conversions: list }), 'Umrechnungen gespeichert.');
  }

  // ---------------------------------------------------------------- Aliase
  let newAlias = $state('');
  async function addAlias(e: SubmitEvent) {
    e.preventDefault();
    if (!newAlias.trim()) return;
    if (await run(() => api.post(`/foods/${food.id}/aliases`, { alias: newAlias }), 'Alias hinzugefügt.')) newAlias = '';
  }

  // ---------------------------------------------------------------- Produkte und Preise
  let productDialog = $state(false);
  let product = $state({ name: '', brand: '', packageSize: '', ean: '' });
  let lookup = $state<ExternalProduct | null>(null);
  let lookupBusy = $state(false);
  let lookupMessage = $state('');
  let productErrors = $state<Record<string, string>>({});

  function openProduct() {
    product = { name: '', brand: '', packageSize: '', ean: '' };
    lookup = null;
    lookupMessage = '';
    productErrors = {};
    error = null;
    productDialog = true;
  }

  async function doLookup() {
    lookupMessage = '';
    lookupBusy = true;
    try {
      const found = await api.get<ExternalProduct>('/products/lookup', { params: { ean: product.ean.trim() } });
      lookup = found;
      product.name = found.name;
      product.brand = found.brand ?? '';
      if (found.packageSize) product.packageSize = inputNumber(found.packageSize);
      lookupMessage = `Gefunden bei Open Food Facts${found.packageSize ? '' : ' – Packungsgröße bitte ergänzen'}. Prüfe die Angaben vor dem Speichern.`;
    } catch (err) {
      lookup = null;
      lookupMessage = messageOf(err);
    } finally {
      lookupBusy = false;
    }
  }

  async function saveProduct(e: SubmitEvent) {
    e.preventDefault();
    productErrors = {};
    const size = parseNumber(product.packageSize);
    if (size === null || size <= 0) {
      productErrors.packageSize = `Packungsgröße in ${unitLabel} angeben.`;
      return;
    }
    const fromOff = lookup !== null && lookup.ean === product.ean.trim();
    const ok = await run(
      () =>
        api.post('/products', {
          foodId: food.id,
          name: product.name,
          brand: product.brand.trim() || null,
          packageSize: size,
          ean: product.ean.trim() || null,
          source: fromOff ? 'off' : 'manual',
          nutrients: fromOff ? lookup!.nutrients : undefined,
        }),
      'Produkt angelegt. Erfasse jetzt den Preis.',
    );
    if (ok) productDialog = false;
    else if (error instanceof ApiError) productErrors = error.fieldErrors;
  }

  async function removeProduct(p: Product) {
    if (!confirm(`Produkt „${p.name}“ löschen?`)) return;
    await run(() => api.delete(`/products/${p.id}`), 'Produkt gelöscht.');
  }

  let priceDialog = $state<Product | null>(null);
  let price = $state({ euro: '', observedOn: '', storeId: '', newStore: '', kind: 'purchase', isOffer: false });
  let priceErrors = $state<Record<string, string>>({});
  const todayIso = () => new Date().toLocaleDateString('sv-SE');

  function openPrice(p: Product) {
    price = { euro: '', observedOn: todayIso(), storeId: '', newStore: '', kind: 'purchase', isOffer: false };
    priceErrors = {};
    error = null;
    priceDialog = p;
  }

  async function savePrice(e: SubmitEvent) {
    e.preventDefault();
    if (!priceDialog) return;
    priceErrors = {};
    const cents = eurosToCents(price.euro);
    if (cents === null) {
      priceErrors.priceCents = 'Bitte einen Preis angeben, z. B. 1,29.';
      return;
    }
    const target = priceDialog;
    const ok = await run(async () => {
      let storeId = price.storeId || null;
      if (price.storeId === '__new' && price.newStore.trim()) {
        const store = await api.post<{ id: string }>('/stores', { name: price.newStore });
        storeId = store.id;
      } else if (price.storeId === '__new') storeId = null;
      await api.post(`/products/${target.id}/prices`, {
        priceCents: cents,
        observedOn: price.observedOn,
        storeId,
        kind: price.kind,
        isOffer: price.isOffer,
      });
    }, 'Preis gespeichert.');
    if (ok) priceDialog = null;
    else if (error instanceof ApiError) priceErrors = error.fieldErrors;
  }

  const monthNames = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
</script>

<svelte:head><title>{food.name} – MyFood</title></svelte:head>

<div class="stack">
  <a class="small" href="/lebensmittel">← Alle Lebensmittel</a>

  <header class="row-between">
    <div class="page-head">
      <h1>{food.name}</h1>
      <p>
        {food.category?.name ?? 'Ohne Kategorie'} · Bezug auf 100 {unitLabel}
        {#if food.isGlobal}<span class="badge neutral">Gemeinsamer Stammdatensatz · nur lesbar</span>{/if}
        {#each food.dietFlags as d (d)}<span class="badge neutral">{DIET_LABELS[d]}</span>{' '}{/each}
      </p>
    </div>
    {#if editable}<button class="btn btn-danger" onclick={removeFood} disabled={busy}>Löschen</button>{/if}
  </header>

  {#if error && !productDialog && !priceDialog}<ErrorNotice {error} />{/if}
  {#if food.missingRequiredNutrients.length > 0}
    <div class="notice warn" role="status">
      Es fehlen Pflicht-Nährwerte: {food.missingRequiredNutrients.map((c) => nutrientDefs.find((d) => d.code === c)?.name ?? c).join(', ')}. Rezepte mit
      diesem Lebensmittel gelten dadurch als unvollständig.
    </div>
  {/if}

  <div class="grid">
    <!-- Stammdaten -->
    <section class="card stack" aria-labelledby="h-master">
      <h2 id="h-master">Stammdaten</h2>
      <form class="stack" onsubmit={saveMaster}>
        <label class="field">
          Name
          <input class="input" required maxlength="120" bind:value={master.name} disabled={!editable} aria-invalid={!!masterErrors.name} />
          {#if masterErrors.name}<span class="field-error">{masterErrors.name}</span>{/if}
        </label>
        <label class="field">
          Kategorie
          <select class="select" bind:value={master.categoryId} disabled={!editable}>
            <option value="">Keine</option>
            {#each data.reference?.foodCategories ?? [] as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
          </select>
        </label>
        <div class="two">
          <label class="field">
            Dichte (g pro ml)
            <input class="input" inputmode="decimal" placeholder="z. B. 1,03" bind:value={master.densityGPerMl} disabled={!editable} aria-invalid={!!masterErrors.densityGPerMl} />
            <span class="hint">Nur nötig, wenn Rezepte in ml und g gemischt rechnen.</span>
            {#if masterErrors.densityGPerMl}<span class="field-error">{masterErrors.densityGPerMl}</span>{/if}
          </label>
          <label class="field">
            Referenzpreis (€ pro {kgLabel})
            <input class="input" inputmode="decimal" placeholder="z. B. 2,50" bind:value={master.referencePrice} disabled={!editable} aria-invalid={!!masterErrors.referencePrice} />
            <span class="hint">Grobschätzung, wenn kein Produktpreis vorliegt.</span>
            {#if masterErrors.referencePrice}<span class="field-error">{masterErrors.referencePrice}</span>{/if}
          </label>
        </div>
        <fieldset class="flags">
          <legend class="small muted">Ernährung</legend>
          {#each DIET_FLAGS as d (d)}
            <label class="check"><input type="checkbox" value={d} bind:group={master.dietFlags} disabled={!editable} /> {DIET_LABELS[d]}</label>
          {/each}
          <label class="check"><input type="checkbox" bind:checked={master.isBasic} disabled={!editable} /> Basiszutat (z. B. Salz, Wasser)</label>
        </fieldset>
        <label class="field">
          Notizen
          <textarea class="textarea" maxlength="2000" bind:value={master.notes} disabled={!editable}></textarea>
        </label>
        {#if food.seasonMonths?.length}
          <p class="small muted">Saison: {food.seasonMonths.map((m) => monthNames[m - 1]).join(', ')}</p>
        {/if}
        {#if editable}<div><button class="btn btn-primary" type="submit" disabled={busy}>Speichern</button></div>{/if}
      </form>
    </section>

    <!-- Nährwerte -->
    <section class="card stack" aria-labelledby="h-nutr">
      <h2 id="h-nutr">Nährwerte pro 100 {unitLabel}</h2>
      {#if editable}
        <form class="stack" onsubmit={saveNutrients}>
          <div class="nutr">
            {#each nutrientDefs as def (def.code)}
              {@const eff = effectiveNutrients.get(def.code)}
              <label class="field">
                <span>{def.name} ({def.unit}){def.required ? ' *' : ''}</span>
                <input class="input" inputmode="decimal" bind:value={nutrientInput[def.code]} aria-invalid={!!nutrientErrors[def.code]} placeholder={eff && eff.source !== 'manual' ? `${qty(eff.per100, 2)} (${SOURCE_LABELS[eff.source] ?? eff.source})` : ''} />
                {#if nutrientErrors[def.code]}<span class="field-error">{nutrientErrors[def.code]}</span>{/if}
              </label>
            {/each}
          </div>
          <p class="small muted">* Pflichtwert. Manuell eingetragene Werte haben Vorrang vor Werten aus anderen Quellen. Leere Felder werden nicht gespeichert.</p>
          <div><button class="btn btn-primary" type="submit" disabled={busy}>Nährwerte speichern</button></div>
        </form>
      {/if}
      {#if food.nutrients.length > 0}
        <table class="table small">
          <thead><tr><th>Nährwert</th><th class="num">pro 100 {unitLabel}</th><th>Quelle</th><th>Stand</th></tr></thead>
          <tbody>
            {#each food.nutrients as n (n.code + n.source)}
              <tr class:dim={!n.effective}>
                <td>{nutrientDefs.find((d) => d.code === n.code)?.name ?? n.code}</td>
                <td class="num">{qty(n.per100, 2)} {nutrientDefs.find((d) => d.code === n.code)?.unit}</td>
                <td>{SOURCE_LABELS[n.source] ?? n.source}{#if !n.effective} <Info text="Wird nicht verwendet, weil eine Quelle mit höherer Qualität vorliegt." />{/if}</td>
                <td>{date(n.retrievedAt)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <p class="muted">Noch keine Nährwerte erfasst.</p>
      {/if}
    </section>
  </div>

  <!-- Umrechnungen und Aliase -->
  <div class="grid">
    <section class="card stack" aria-labelledby="h-conv">
      <h2 id="h-conv">Umrechnungen <Info text="Wie viel Gramm bzw. Milliliter eine Einheit wiegt, z. B. 1 Zehe = 5 g. Nötig, damit Rezepte in Stück, Bund oder Dose rechnen können." /></h2>
      <form class="stack" onsubmit={saveConversions}>
        {#each conversions as c, i (c.unit)}
          <div class="row conv">
            <span class="unit">1 {UNITS[c.unit].label} =</span>
            <input class="input amount" inputmode="decimal" aria-label="Menge in {unitLabel} für {UNITS[c.unit].label}" bind:value={c.baseAmount} disabled={!editable} />
            <span>{unitLabel}</span>
            {#if editable}<button type="button" class="btn btn-ghost btn-s" aria-label="Umrechnung {UNITS[c.unit].label} entfernen" onclick={() => conversions.splice(i, 1)}>✕</button>{/if}
          </div>
        {:else}
          <p class="muted">Keine Umrechnungen.</p>
        {/each}
        {#if convError}<span class="field-error">{convError}</span>{/if}
        {#if editable}
          <div class="row">
            <select class="select add" aria-label="Einheit hinzufügen" onchange={(e) => { const u = e.currentTarget.value as UnitCode; if (u) conversions.push({ unit: u, baseAmount: '' }); e.currentTarget.value = ''; }}>
              <option value="">+ Einheit hinzufügen</option>
              {#each freeUnits as u (u)}<option value={u}>{UNITS[u].label}</option>{/each}
            </select>
            <button class="btn btn-primary" type="submit" disabled={busy}>Speichern</button>
          </div>
        {/if}
      </form>
    </section>

    <section class="card stack" aria-labelledby="h-alias">
      <h2 id="h-alias">Aliase <Info text="Andere Schreibweisen, die beim Einfügen von Rezepten automatisch diesem Lebensmittel zugeordnet werden." /></h2>
      <div class="row">
        {#each food.aliases as a (a.id)}
          <span class="badge neutral">
            {a.alias}
            {#if canWrite}<button class="x" aria-label="Alias {a.alias} entfernen" onclick={() => run(() => api.delete(`/foods/${food.id}/aliases/${a.id}`), 'Alias entfernt.')}>✕</button>{/if}
          </span>
        {:else}
          <span class="muted">Keine Aliase.</span>
        {/each}
      </div>
      {#if canWrite}
        <form class="row" onsubmit={addAlias}>
          <input class="input grow" aria-label="Neuer Alias" maxlength="120" placeholder="z. B. Quark mager" bind:value={newAlias} />
          <button class="btn" type="submit" disabled={busy || !newAlias.trim()}>Hinzufügen</button>
        </form>
      {/if}
    </section>
  </div>

  <!-- Produkte -->
  <section class="stack" aria-labelledby="h-prod">
    <div class="row-between">
      <h2 id="h-prod">Produkte und Preise</h2>
      {#if canWrite}<button class="btn" onclick={openProduct}>+ Produkt</button>{/if}
    </div>
    {#each data.products as { product: p, prices } (p.id)}
      <article class="card stack">
        <div class="row-between">
          <div>
            <h3>{p.name}{#if p.brand} <span class="muted">· {p.brand}</span>{/if}</h3>
            <p class="small muted">
              {qty(p.packageSize)} {unitLabel}{#if p.ean} · EAN {p.ean}{/if} · {p.source === 'off' ? 'Open Food Facts' : 'manuell erfasst'}
            </p>
          </div>
          <div class="row">
            <PriceChart points={prices} />
            {#if canWrite}
              <button class="btn btn-s" onclick={() => openPrice(p)}>+ Preis</button>
              <button class="btn btn-ghost btn-s" onclick={() => removeProduct(p)} aria-label="Produkt {p.name} löschen">Löschen</button>
            {/if}
          </div>
        </div>
        {#if prices.length > 0}
          <div class="table-wrap">
            <table class="table small">
              <thead><tr><th>Datum</th><th class="num">Packung</th><th class="num">pro {kgLabel}</th><th>Händler</th><th>Art</th></tr></thead>
              <tbody>
                {#each prices as pr (pr.id)}
                  <tr>
                    <td>{date(pr.observedOn)}</td>
                    <td class="num">{euro(pr.priceCents)}{#if pr.packageSize !== p.packageSize} <Info text="Abweichende Packungsgröße: {qty(pr.packageSize)} {unitLabel}" />{/if}</td>
                    <td class="num">{euro(pr.unitPriceCentsPerK)}</td>
                    <td>{pr.storeName ?? '–'}</td>
                    <td>{PRICE_KIND_LABELS[pr.kind] ?? pr.kind}{#if pr.isOffer} <span class="badge warn">Angebot</span>{/if}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else}
          <p class="muted">Noch kein Preis erfasst.</p>
        {/if}
      </article>
    {:else}
      <div class="card empty">Noch kein Produkt. Lege eines an, um Preise zu erfassen und Kosten zu berechnen.</div>
    {/each}
  </section>

  <!-- Verwendung -->
  <section class="card stack" aria-labelledby="h-use">
    <h2 id="h-use">Verwendung in Rezepten</h2>
    {#if data.usage.recipes.length === 0}
      <p class="muted">Wird noch in keinem Rezept verwendet.</p>
    {:else}
      <ul class="plain">
        {#each data.usage.recipes as r (r.id)}
          <li>
            <a href="/rezepte/{r.id}">{r.name}</a>
            {#if r.amount !== null}<span class="muted"> · {qty(r.amount)} {r.unit ?? ''}</span>{/if}
            {#if r.archived}<span class="badge neutral">archiviert</span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</div>

<Dialog bind:open={productDialog} title="Neues Produkt">
  <form class="stack" onsubmit={saveProduct}>
    {#if error}<ErrorNotice {error} />{/if}
    <div class="row">
      <label class="field grow">
        EAN (optional)
        <input class="input" inputmode="numeric" maxlength="14" bind:value={product.ean} aria-invalid={!!productErrors.ean} />
        {#if productErrors.ean}<span class="field-error">{productErrors.ean}</span>{/if}
      </label>
      <button type="button" class="btn lookup" onclick={doLookup} disabled={lookupBusy || !product.ean.trim()}>
        {lookupBusy ? 'Suche …' : 'Bei Open Food Facts suchen'}
      </button>
    </div>
    {#if lookupMessage}<div class="notice" role="status">{lookupMessage}</div>{/if}
    {#if lookup && Object.keys(lookup.nutrients).length > 0}
      <p class="small muted">
        Übernommene Nährwerte (pro 100 {lookup.packageUnit ?? unitLabel}):
        {Object.entries(lookup.nutrients).map(([c, v]) => `${nutrientDefs.find((d) => d.code === c)?.name ?? c} ${qty(v, 1)}`).join(' · ')}
      </p>
    {/if}
    <label class="field">
      Produktname
      <input class="input" required maxlength="200" bind:value={product.name} aria-invalid={!!productErrors.name} />
      {#if productErrors.name}<span class="field-error">{productErrors.name}</span>{/if}
    </label>
    <div class="two">
      <label class="field">
        Marke
        <input class="input" maxlength="120" bind:value={product.brand} />
      </label>
      <label class="field">
        Packungsgröße ({unitLabel})
        <input class="input" required inputmode="decimal" bind:value={product.packageSize} aria-invalid={!!productErrors.packageSize} />
        {#if productErrors.packageSize}<span class="field-error">{productErrors.packageSize}</span>{/if}
      </label>
    </div>
    <div class="row">
      <button class="btn btn-primary" type="submit" disabled={busy}>Produkt anlegen</button>
      <button class="btn" type="button" onclick={() => (productDialog = false)}>Abbrechen</button>
    </div>
  </form>
</Dialog>

<Dialog open={priceDialog !== null} title="Preis erfassen" onclose={() => (priceDialog = null)}>
  <form class="stack" onsubmit={savePrice}>
    {#if error}<ErrorNotice {error} />{/if}
    <p class="muted small">{priceDialog?.name} · {priceDialog ? qty(priceDialog.packageSize) : ''} {unitLabel}</p>
    <div class="two">
      <label class="field">
        Packungspreis (€)
        <input class="input" required inputmode="decimal" placeholder="1,29" bind:value={price.euro} aria-invalid={!!priceErrors.priceCents} />
        {#if priceErrors.priceCents}<span class="field-error">{priceErrors.priceCents}</span>{/if}
      </label>
      <label class="field">
        Datum
        <input class="input" type="date" required max={todayIso()} bind:value={price.observedOn} />
      </label>
    </div>
    <label class="field">
      Händler
      <select class="select" bind:value={price.storeId}>
        <option value="">Unbekannt</option>
        {#each data.stores as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
        <option value="__new">Neuer Händler …</option>
      </select>
    </label>
    {#if price.storeId === '__new'}
      <label class="field">Name des Händlers <input class="input" maxlength="120" bind:value={price.newStore} /></label>
    {/if}
    <div class="two">
      <label class="field">
        Art
        <select class="select" bind:value={price.kind}>
          {#each Object.entries(PRICE_KIND_LABELS) as [k, l] (k)}<option value={k}>{l}</option>{/each}
        </select>
      </label>
      <label class="check offer"><input type="checkbox" bind:checked={price.isOffer} /> Angebotspreis</label>
    </div>
    <div class="row">
      <button class="btn btn-primary" type="submit" disabled={busy}>Preis speichern</button>
      <button class="btn" type="button" onclick={() => (priceDialog = null)}>Abbrechen</button>
    </div>
  </form>
</Dialog>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
    gap: var(--space-4);
    align-items: start;
  }
  .two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: var(--space-3);
  }
  .nutr {
    align-items: end;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: var(--space-3);
  }
  .flags {
    border: 0;
    padding: 0;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
  }
  .check {
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
  .offer {
    align-self: end;
    min-height: 42px;
  }
  .conv .amount {
    width: 110px;
  }
  .unit {
    min-width: 110px;
  }
  .add {
    width: auto;
  }
  .lookup {
    align-self: end;
  }
  .dim td {
    color: var(--muted);
  }
  .x {
    background: none;
    border: 0;
    cursor: pointer;
    color: inherit;
    padding: 0 0 0 4px;
  }
  ul.plain {
    margin: 0;
    padding-left: 18px;
  }
</style>
