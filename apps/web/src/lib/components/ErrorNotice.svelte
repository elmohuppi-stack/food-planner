<script lang="ts">
  import { messageOf } from '$lib/api/client';
  import Icon from './Icon.svelte';

  let { error, retry }: { error: unknown; retry?: () => void } = $props();
</script>

<div class="notice error" role="alert">
  <Icon name="warning" />
  <div class="grow">{messageOf(error)}</div>
  {#if retry}<button class="btn btn-s" onclick={retry}>Erneut versuchen</button>{/if}
</div>
