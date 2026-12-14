<script lang="ts">
  import { toasts } from '$lib/toast.svelte';
</script>

<div class="toasts" aria-live="polite">
  {#each toasts.items as t (t.id)}
    <div class="toast" class:error={t.kind === 'error'} role={t.kind === 'error' ? 'alert' : 'status'}>
      <span>{t.text}</span>
      <button class="close" onclick={() => toasts.dismiss(t.id)} aria-label="Schließen">×</button>
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    right: 16px;
    bottom: calc(var(--tabbar-height) + 16px);
    z-index: 100;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: min(420px, calc(100vw - 32px));
  }
  @media (min-width: 820px) {
    .toasts {
      bottom: 16px;
    }
  }
  .toast {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    justify-content: space-between;
    background: var(--text);
    color: var(--bg);
    padding: 12px 14px;
    border-radius: var(--radius-m);
    box-shadow: var(--shadow);
  }
  .toast.error {
    background: var(--danger);
    color: #fff;
  }
  .close {
    background: none;
    border: 0;
    color: inherit;
    font-size: 1.2rem;
    line-height: 1;
    cursor: pointer;
  }
</style>
