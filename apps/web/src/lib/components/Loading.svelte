<script lang="ts">
  let { lines = 3 }: { lines?: number } = $props();
</script>

<div class="stack-s" role="status" aria-label="Lädt …">
  {#each Array(lines) as _, i (i)}
    <div class="skeleton" style="height: 1.1em; width: {100 - i * 12}%"></div>
  {/each}
</div>
