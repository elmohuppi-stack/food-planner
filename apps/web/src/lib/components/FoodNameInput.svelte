<script lang="ts">
  import { api } from '$lib/api/client';

  interface Hit {
    id: string;
    name: string;
    baseUnit: 'g' | 'ml';
    matchedAlias: string | null;
  }

  /** Autocomplete für Lebensmittel (Name oder Alias). */
  let {
    onselect,
    placeholder = 'Lebensmittel suchen …',
    label = 'Lebensmittel',
    id = 'food-search',
  }: { onselect: (hit: Hit) => void; placeholder?: string; label?: string; id?: string } = $props();

  let q = $state('');
  let hits = $state<Hit[]>([]);
  let open = $state(false);
  let active = $state(-1);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  function input() {
    clearTimeout(timer);
    active = -1;
    if (q.trim().length < 1) {
      hits = [];
      open = false;
      return;
    }
    timer = setTimeout(async () => {
      const mine = ++seq;
      try {
        const res = await api.get<Hit[]>('/foods/search', { params: { q: q.trim() } });
        if (mine !== seq) return;
        hits = res;
        open = true;
      } catch {
        hits = [];
      }
    }, 200);
  }

  function pick(hit: Hit) {
    open = false;
    q = '';
    hits = [];
    onselect(hit);
  }

  function key(e: KeyboardEvent) {
    if (!open || hits.length === 0) return;
    if (e.key === 'ArrowDown') {
      active = (active + 1) % hits.length;
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      active = (active - 1 + hits.length) % hits.length;
      e.preventDefault();
    } else if (e.key === 'Enter' && active >= 0) {
      pick(hits[active]!);
      e.preventDefault();
    } else if (e.key === 'Escape') {
      open = false;
    }
  }
</script>

<div class="wrap">
  <label class="field" for={id}>
    {label}
    <input
      {id}
      class="input"
      type="search"
      autocomplete="off"
      role="combobox"
      aria-expanded={open}
      aria-controls="{id}-list"
      {placeholder}
      bind:value={q}
      oninput={input}
      onkeydown={key}
      onblur={() => setTimeout(() => (open = false), 150)}
    />
  </label>
  {#if open}
    <ul id="{id}-list" class="list" role="listbox">
      {#each hits as hit, i (hit.id)}
        <li role="option" aria-selected={i === active}>
          <button type="button" class:active={i === active} onmousedown={(e) => e.preventDefault()} onclick={() => pick(hit)}>
            {hit.name}{#if hit.matchedAlias}<span class="muted small"> · {hit.matchedAlias}</span>{/if}
          </button>
        </li>
      {:else}
        <li class="muted small none">Kein Treffer</li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .wrap {
    position: relative;
  }
  .list {
    position: absolute;
    z-index: 20;
    left: 0;
    right: 0;
    margin: 4px 0 0;
    padding: 4px;
    list-style: none;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    box-shadow: var(--shadow);
    max-height: 280px;
    overflow-y: auto;
  }
  .list button {
    width: 100%;
    text-align: left;
    padding: 8px 10px;
    background: none;
    border: 0;
    border-radius: var(--radius-s);
    font: inherit;
    color: var(--text);
    cursor: pointer;
  }
  .list button:hover,
  .list button.active {
    background: var(--accent-soft);
  }
  .none {
    padding: 8px 10px;
  }
</style>
