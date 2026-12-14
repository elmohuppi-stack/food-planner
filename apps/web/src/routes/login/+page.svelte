<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import { api, ApiError, messageOf } from '$lib/api/client';
  import LegalLinks from '$lib/components/LegalLinks.svelte';
  import { safeNext } from '$lib/safe-next';
  import '$lib/styles/tokens.css';
  import '$lib/styles/base.css';

  let email = $state('');
  let password = $state('');
  let busy = $state(false);
  let error = $state<string | null>(null);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = null;
    try {
      await api.post('/auth/login', { email, password });
      await invalidateAll();
      await goto(safeNext(page.url.searchParams.get('next')), { replaceState: true });
    } catch (err) {
      error =
        err instanceof ApiError && err.status === 429
          ? 'Zu viele Versuche. Bitte warte einen Moment.'
          : messageOf(err);
      password = '';
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Anmelden – MyFood</title></svelte:head>

<div class="wrap">
  <form class="card stack pad-l" onsubmit={submit}>
    <div>
      <div class="logo">MyFood</div>
      <p class="muted">Dein Kochbuch mit Kosten und Nährwerten.</p>
    </div>

    {#if error}<div class="notice error" role="alert">{error}</div>{/if}

    <label class="field">
      E-Mail-Adresse
      <input class="input" type="email" name="email" autocomplete="username" required bind:value={email} />
    </label>
    <label class="field">
      Passwort
      <input class="input" type="password" name="password" autocomplete="current-password" required bind:value={password} />
    </label>
    <button class="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Anmelden …' : 'Anmelden'}</button>
  </form>
  <LegalLinks />
</div>

<style>
  .wrap {
    max-width: 420px;
    margin: 14vh auto 0;
    padding: 0 16px;
  }
  .logo {
    font-size: 1.9rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--accent);
  }
</style>
