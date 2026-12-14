<script lang="ts">
  import { goto } from '$app/navigation';
  import { stashDraft } from '$lib/import-draft';
  import { splitRecipeText } from '@myfood/shared';

  let text = $state('');
  const result = $derived(text.trim() ? splitRecipeText(text) : null);

  function next() {
    if (!result) return;
    stashDraft(result);
    void goto('/rezepte/neu?import=1');
  }
</script>

<svelte:head><title>Rezept importieren – MyFood</title></svelte:head>

<div class="stack">
  <a class="small" href="/rezepte">← Alle Rezepte</a>
  <header class="page-head">
    <h1>Rezepttext importieren</h1>
    <p>Füge einen kompletten Rezepttext ein. MyFood trennt Titel, Zutaten und Schritte; danach prüfst du alles im Editor, bevor etwas gespeichert wird.</p>
  </header>

  <div class="grid">
    <section class="card stack">
      <label class="field" for="txt">Rezepttext</label>
      <textarea id="txt" class="textarea" rows="18" bind:value={text} placeholder={'Quarkspeise\nFür 4 Portionen\n\nZutaten\n250 g Magerquark\n2 EL Olivenöl\n\nZubereitung\n1. Quark glatt rühren.\n2. Öl unterheben.'}></textarea>
    </section>

    <section class="card stack" aria-live="polite" aria-label="Erkannte Aufteilung">
      <h2>So wurde der Text getrennt</h2>
      {#if !result}
        <p class="muted">Sobald du Text einfügst, siehst du hier die Aufteilung.</p>
      {:else}
        <dl class="stack-s">
          <div><dt class="small muted">Titel</dt><dd><strong>{result.title || '– nicht erkannt –'}</strong></dd></div>
          <div><dt class="small muted">Portionen</dt><dd>{result.servings ?? '– nicht erkannt (Standard 4) –'}</dd></div>
          <div>
            <dt class="small muted">Zutaten ({result.ingredients.length})</dt>
            <dd>
              {#if result.ingredients.length === 0}<span class="badge warn">keine erkannt</span>
              {:else}<ul>{#each result.ingredients as i, n (n)}<li>{i}</li>{/each}</ul>{/if}
            </dd>
          </div>
          <div>
            <dt class="small muted">Schritte ({result.steps.length})</dt>
            <dd>
              {#if result.steps.length === 0}<span class="badge warn">keine erkannt</span>
              {:else}<ol>{#each result.steps as s, n (n)}<li>{s}</li>{/each}</ol>{/if}
            </dd>
          </div>
        </dl>
        <div class="row">
          <button class="btn btn-primary" onclick={next}>Im Editor prüfen</button>
          <span class="small muted">Gespeichert wird erst dort.</span>
        </div>
      {/if}
    </section>
  </div>
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
    gap: var(--space-4);
    align-items: start;
  }
  dd {
    margin: 0;
  }
  ul,
  ol {
    margin: 4px 0 0;
    padding-left: 1.3em;
  }
</style>
