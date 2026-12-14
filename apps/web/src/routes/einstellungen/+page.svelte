<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { api, ApiError, messageOf } from '$lib/api/client';
  import { STRATEGY_LABELS, type CostStrategy } from '$lib/api/types';
  import Dialog from '$lib/components/Dialog.svelte';
  import ErrorNotice from '$lib/components/ErrorNotice.svelte';
  import Info from '$lib/components/Info.svelte';
  import { inputNumber, parseNumber, qty } from '$lib/format';
  import { theme } from '$lib/theme.svelte';
  import { toasts } from '$lib/toast.svelte';
  import { COST_STRATEGIES, MAX_PORTION_FACTOR, MIN_PORTION_FACTOR, type Member } from '@myfood/shared';

  let { data } = $props();
  const role = $derived(data.me?.user.role);
  const isOwner = $derived(role === 'owner');
  const canWrite = $derived(role !== 'viewer');

  let busy = $state(false);
  let error = $state<unknown>(null);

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
      return false;
    } finally {
      busy = false;
    }
  }

  // ---------------------------------------------------------------- Haushalt
  let hhName = $state('');
  let hhStrategy = $state<CostStrategy>('last_purchase');
  $effect(() => {
    hhName = data.household.name;
    hhStrategy = data.household.defaultCostStrategy;
  });
  const strategyHelp: Record<CostStrategy, string> = {
    last_purchase: 'Der zuletzt bezahlte Preis. Entspricht am ehesten dem, was es heute kostet.',
    cheapest: 'Der niedrigste erfasste Preis der letzten 90 Tage, auch Angebote.',
    average: 'Der Durchschnitt der Preise der letzten 90 Tage.',
    reference: 'Nur der Referenzpreis am Lebensmittel – unabhängig von Einkäufen.',
  };

  // ---------------------------------------------------------------- Mitglieder
  let memberDialog = $state(false);
  let editing = $state<Member | null>(null);
  let m = $state({ name: '', factor: '1', active: true });
  let memberError = $state('');

  function openMember(member: Member | null) {
    editing = member;
    m = member
      ? { name: member.name, factor: inputNumber(member.portionFactor), active: member.active }
      : { name: '', factor: '1', active: true };
    memberError = '';
    error = null;
    memberDialog = true;
  }

  async function saveMember(e: SubmitEvent) {
    e.preventDefault();
    const factor = parseNumber(m.factor);
    if (factor === null || factor < MIN_PORTION_FACTOR || factor > MAX_PORTION_FACTOR) {
      memberError = `Der Portionsfaktor muss zwischen ${qty(MIN_PORTION_FACTOR, 1)} und ${qty(MAX_PORTION_FACTOR, 0)} liegen.`;
      return;
    }
    memberError = '';
    const body = { name: m.name, portionFactor: factor, active: m.active };
    const ok = await run(
      () => (editing ? api.patch(`/household/members/${editing.id}`, body) : api.post('/household/members', body)),
      editing ? 'Mitglied gespeichert.' : 'Mitglied angelegt.',
    );
    if (ok) memberDialog = false;
  }

  async function removeMember(member: Member) {
    if (!confirm(`„${member.name}“ aus dem Haushalt entfernen?`)) return;
    await run(() => api.delete(`/household/members/${member.id}`), 'Mitglied entfernt.');
  }

  // ---------------------------------------------------------------- Händler
  let newStore = $state('');
  async function addStore(e: SubmitEvent) {
    e.preventDefault();
    if (!newStore.trim()) return;
    if (await run(() => api.post('/stores', { name: newStore }), 'Händler angelegt.')) newStore = '';
  }
</script>

<svelte:head><title>Einstellungen – MyFood</title></svelte:head>

<div class="stack">
  <header class="page-head">
    <h1>Einstellungen</h1>
    <p>{data.household.name}</p>
  </header>

  {#if error && !memberDialog}<ErrorNotice {error} />{/if}

  <section class="card stack" aria-labelledby="h-hh">
    <h2 id="h-hh">Haushalt</h2>
    <form
      class="stack"
      onsubmit={(e) => {
        e.preventDefault();
        void run(() => api.patch('/household', { name: hhName, defaultCostStrategy: hhStrategy }), 'Haushalt gespeichert.');
      }}
    >
      <label class="field">
        Name
        <input class="input" required maxlength="120" bind:value={hhName} disabled={!isOwner} />
      </label>
      <label class="field">
        Standard-Preisbasis für Kosten
        <select class="select" bind:value={hhStrategy} disabled={!isOwner}>
          {#each COST_STRATEGIES as s (s)}<option value={s}>{STRATEGY_LABELS[s]}</option>{/each}
        </select>
        <span class="hint">{strategyHelp[hhStrategy]}</span>
      </label>
      {#if isOwner}
        <div><button class="btn btn-primary" type="submit" disabled={busy}>Speichern</button></div>
      {:else}
        <p class="small muted">Nur der Inhaber des Haushalts kann diese Einstellungen ändern.</p>
      {/if}
    </form>
  </section>

  <section class="card stack" aria-labelledby="h-mem">
    <div class="row-between">
      <h2 id="h-mem">Haushaltsmitglieder <Info text="Der Portionsfaktor sagt, wie viel eine Person im Vergleich zu einer Standardportion isst: 1 für Erwachsene, z. B. 0,6 für ein Kind. Die Summe bestimmt, wie viele Portionen „Für den Haushalt“ kocht." /></h2>
      {#if canWrite}<button class="btn" onclick={() => openMember(null)}>+ Mitglied</button>{/if}
    </div>
    {#if data.members.length === 0}
      <p class="muted">Noch keine Mitglieder. Lege alle an, die mitessen – dann rechnet „Für den Haushalt“ die passenden Mengen.</p>
    {:else}
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Name</th><th class="num">Portionsfaktor</th><th>Status</th><th><span class="sr-only">Aktionen</span></th></tr></thead>
          <tbody>
            {#each data.members as member (member.id)}
              <tr class:off={!member.active}>
                <td><strong>{member.name}</strong></td>
                <td class="num">{qty(member.portionFactor, 2)}</td>
                <td>{member.active ? 'isst mit' : 'pausiert'}</td>
                <td class="num">
                  {#if canWrite}
                    <button class="btn btn-s" onclick={() => openMember(member)}>Bearbeiten</button>
                    <button class="btn btn-ghost btn-s" onclick={() => removeMember(member)} aria-label="{member.name} entfernen">Entfernen</button>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
          <tfoot>
            <tr><th>Summe (aktive)</th><th class="num">{qty(data.totalPortions, 2)}</th><th colspan="2">Standardportionen für den Haushalt</th></tr>
          </tfoot>
        </table>
      </div>
    {/if}
  </section>

  <section class="card stack" aria-labelledby="h-stores">
    <h2 id="h-stores">Händler</h2>
    <div class="row">
      {#each data.stores as s (s.id)}<span class="badge neutral">{s.name}</span>{:else}<span class="muted">Noch keine Händler. Sie entstehen auch beim Erfassen von Preisen.</span>{/each}
    </div>
    {#if canWrite}
      <form class="row" onsubmit={addStore}>
        <input class="input grow" aria-label="Neuer Händler" maxlength="120" placeholder="z. B. REWE" bind:value={newStore} />
        <button class="btn" type="submit" disabled={busy || !newStore.trim()}>Hinzufügen</button>
      </form>
    {/if}
  </section>

  <section class="card stack" aria-labelledby="h-look">
    <h2 id="h-look">Darstellung</h2>
    <div class="row" role="group" aria-label="Design">
      <button class="chip" aria-pressed={theme.value === 'auto'} onclick={() => theme.set('auto')}>Automatisch</button>
      <button class="chip" aria-pressed={theme.value === 'light'} onclick={() => theme.set('light')}>Hell</button>
      <button class="chip" aria-pressed={theme.value === 'dark'} onclick={() => theme.set('dark')}>Dunkel</button>
    </div>
  </section>

  <section class="card stack" aria-labelledby="h-exp">
    <h2 id="h-exp">Daten sichern</h2>
    <p class="muted">
      Lädt alle deine Daten als JSON-Datei herunter: Lebensmittel, Produkte und Preise, Rezepte und Kochprotokoll. Konten, Passwörter und berechnete Kennzahlen sind nicht enthalten, Rezeptbilder auch nicht – sie liegen im Upload-Ordner des Servers.
    </p>
    <div><a class="btn" href="/api/v1/export" download>Export herunterladen</a></div>
  </section>
</div>

<Dialog bind:open={memberDialog} title={editing ? 'Mitglied bearbeiten' : 'Neues Mitglied'}>
  <form class="stack" onsubmit={saveMember}>
    {#if error}<ErrorNotice {error} />{/if}
    <label class="field">
      Name
      <input class="input" required maxlength="80" bind:value={m.name} />
    </label>
    <label class="field">
      Portionsfaktor
      <input class="input" inputmode="decimal" bind:value={m.factor} aria-invalid={!!memberError} />
      <span class="hint">1 = eine Standardportion. Beispiele: Erwachsene 1, Kind 0,6.</span>
      {#if memberError}<span class="field-error">{memberError}</span>{/if}
    </label>
    <label class="check"><input type="checkbox" bind:checked={m.active} /> isst aktuell mit</label>
    <div class="row">
      <button class="btn btn-primary" type="submit" disabled={busy}>Speichern</button>
      <button class="btn" type="button" onclick={() => (memberDialog = false)}>Abbrechen</button>
    </div>
  </form>
</Dialog>

<style>
  .off td {
    color: var(--muted);
  }
  .check {
    display: inline-flex;
    gap: 8px;
    align-items: center;
  }
  tfoot th {
    background: var(--surface-2);
    color: var(--text);
  }
</style>
