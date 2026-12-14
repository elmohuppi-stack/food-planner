<script lang="ts">
  import RecipeEditor from '$lib/components/recipe/RecipeEditor.svelte';
  let { data } = $props();
</script>

<svelte:head><title>{data.recipe.name} bearbeiten – MyFood</title></svelte:head>

{#if data.reference}
  {#key data.recipe.id}<RecipeEditor recipe={data.recipe} reference={data.reference} />{/key}
{/if}
