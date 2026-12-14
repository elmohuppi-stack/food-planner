<script lang="ts">
  import Icon from './Icon.svelte';
  let { text }: { text: string } = $props();
</script>

<span class="info" title={text} role="img" aria-label={text}><Icon name="info" size={15} /></span>

<style>
  .info {
    display: inline-flex;
    vertical-align: middle;
    color: var(--muted);
    cursor: help;
  }
</style>
