<script lang="ts">
  let {
    page,
    pageSize,
    total,
    href,
  }: { page: number; pageSize: number; total: number; href: (page: number) => string } = $props();

  const pages = $derived(Math.max(1, Math.ceil(total / pageSize)));
  const from = $derived(total === 0 ? 0 : (page - 1) * pageSize + 1);
  const to = $derived(Math.min(total, page * pageSize));
</script>

{#if total > 0}
  <nav class="row-between pager" aria-label="Seiten">
    <span class="muted small">{from}–{to} von {total}</span>
    <div class="row">
      {#if page > 1}<a class="btn btn-s" href={href(page - 1)}>← Zurück</a>{/if}
      <span class="small muted">Seite {page} von {pages}</span>
      {#if page < pages}<a class="btn btn-s" href={href(page + 1)}>Weiter →</a>{/if}
    </div>
  </nav>
{/if}

<style>
  .pager {
    align-items: center;
  }
</style>
