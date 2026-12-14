<script lang="ts">
  import { page } from '$app/state';
  import RecipeEditor from '$lib/components/recipe/RecipeEditor.svelte';
  import { takeDraft } from '$lib/import-draft';

  let { data } = $props();
  // einmalig beim Öffnen lesen; ohne ?import=1 bleibt ein alter Entwurf unberücksichtigt
  const draft = page.url.searchParams.has('import') ? takeDraft() : null;
</script>

<svelte:head><title>Neues Rezept – MyFood</title></svelte:head>

{#if data.reference}<RecipeEditor recipe={null} reference={data.reference} {draft} />{/if}
