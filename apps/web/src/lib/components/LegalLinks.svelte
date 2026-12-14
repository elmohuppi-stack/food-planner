<script lang="ts">
  import { LEGAL } from '$lib/legal';
</script>

<footer class="legal small muted">
  <a href={LEGAL.impressumUrl}>Impressum</a>
  <span aria-hidden="true">·</span>
  <a href="/datenschutz">Datenschutz</a>
</footer>

<style>
  .legal {
    display: flex;
    gap: 8px;
    justify-content: center;
    padding: var(--space-6) 0 var(--space-4);
  }
  .legal a {
    color: inherit;
  }
</style>
