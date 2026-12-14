<script lang="ts">
  let { data } = $props();
</script>

<svelte:head><title>Dashboard – MyFood</title></svelte:head>

<div class="stack">
  <header class="page-head">
    <h1>Hallo{data.me?.user.displayName ? `, ${data.me.user.displayName}` : ''}</h1>
    <p>{data.me?.household.name}</p>
  </header>
  <p class="muted">Das Dashboard mit Kennzahlen folgt in einem späteren Schritt.</p>
</div>
