<script lang="ts">
  import type { RecipeMetrics } from '$lib/api/types';
  import { DIET_LABELS } from '$lib/api/types';
  import Info from '$lib/components/Info.svelte';

  let { metrics }: { metrics: RecipeMetrics | null } = $props();

  const complete = $derived(!!metrics && metrics.costComplete && metrics.requiredNutritionComplete);
</script>

{#if !metrics}
  <span class="badge neutral">Wird berechnet</span>
{:else}
  {#if complete}
    <span class="badge">vollständig</span>
  {:else}
    <span class="badge warn" title="Kosten oder Nährwerte sind nur Mindestwerte, weil Daten fehlen.">
      unvollständig
    </span>
  {/if}
  {#each metrics.dietFlags as d (d)}<span class="badge neutral">{DIET_LABELS[d]}</span>{/each}
{/if}
