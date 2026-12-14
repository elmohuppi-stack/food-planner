<script lang="ts">
  import RecipeEditor from '$lib/components/recipe/RecipeEditor.svelte';
  let { data } = $props();
</script>

<svelte:head><title>Neues Rezept – MyFood</title></svelte:head>

{#if data.reference}<RecipeEditor recipe={null} reference={data.reference} />{/if}
