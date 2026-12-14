<script lang="ts">
  import '$lib/styles/tokens.css';
  import '$lib/styles/base.css';
  import { goto, invalidateAll } from '$app/navigation';
  import { navigating, page } from '$app/state';
  import { onMount } from 'svelte';
  import { api, setUnauthorizedHandler } from '$lib/api/client';
  import Icon from '$lib/components/Icon.svelte';
  import LegalLinks from '$lib/components/LegalLinks.svelte';
  import Toasts from '$lib/components/Toasts.svelte';
  import { theme } from '$lib/theme.svelte';

  let { data, children } = $props();

  const nav = [
    { href: '/', label: 'Dashboard', icon: 'home' },
    { href: '/rezepte', label: 'Rezepte', icon: 'book' },
    { href: '/lebensmittel', label: 'Lebensmittel', icon: 'apple' },
    { href: '/einstellungen', label: 'Einstellungen', icon: 'gear' },
  ] as const;
  const later = ['Wochenplan', 'Einkaufsliste', 'Vorrat'];

  const isActive = (href: string) =>
    href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);

  onMount(() => {
    theme.apply();
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
    // Abgelaufene Sitzung: zurück zur Anmeldung, aktuelle Seite merken
    setUnauthorizedHandler(() => {
      const here = page.url.pathname + page.url.search;
      if (page.url.pathname !== '/login') void goto(`/login?next=${encodeURIComponent(here)}`);
    });
    return () => setUnauthorizedHandler(null);
  });

  async function logout() {
    await api.post('/auth/logout').catch(() => undefined);
    await invalidateAll();
    await goto('/login');
  }

  const themeLabel = $derived(
    theme.value === 'auto' ? 'Design: automatisch' : theme.value === 'light' ? 'Design: hell' : 'Design: dunkel',
  );
</script>

<svelte:head>
  <title>MyFood</title>
</svelte:head>

{#if navigating.to}<div class="progress" aria-hidden="true"></div>{/if}

{#if data.me}
  <div class="shell">
    <nav class="sidebar" aria-label="Hauptnavigation">
      <a class="brand" href="/">MyFood</a>
      {#each nav as item (item.href)}
        <a class="navlink" class:active={isActive(item.href)} href={item.href} aria-current={isActive(item.href) ? 'page' : undefined}>
          <Icon name={item.icon} />{item.label}
        </a>
      {/each}
      <div class="later">
        {#each later as label (label)}
          <div class="navlink disabled"><span>{label}</span><span class="tag">Phase 2</span></div>
        {/each}
      </div>
      <div class="foot">
        <div class="small muted who">
          {data.me.user.displayName ?? data.me.user.email}<br />{data.me.household.name}
        </div>
        <button class="btn btn-ghost btn-s" onclick={() => theme.cycle()} title={themeLabel} aria-label={themeLabel}>
          <Icon name={theme.value === 'dark' ? 'moon' : theme.value === 'light' ? 'sun' : 'auto'} size={18} />
          {theme.value === 'auto' ? 'Automatisch' : theme.value === 'light' ? 'Hell' : 'Dunkel'}
        </button>
        <button class="btn btn-ghost btn-s" onclick={logout}><Icon name="logout" size={18} />Abmelden</button>
      </div>
    </nav>

    <main class="main" id="inhalt">
      {@render children()}
      <LegalLinks />
    </main>

    <nav class="tabbar" aria-label="Hauptnavigation (mobil)">
      {#each nav as item (item.href)}
        <a class:active={isActive(item.href)} href={item.href} aria-current={isActive(item.href) ? 'page' : undefined}>
          <Icon name={item.icon} /><span>{item.label}</span>
        </a>
      {/each}
    </nav>
  </div>
{:else}
  {@render children()}
{/if}

<Toasts />

<style>
  .shell {
    min-height: 100vh;
    display: grid;
    grid-template-columns: var(--nav-width) minmax(0, 1fr);
  }
  .sidebar {
    position: sticky;
    top: 0;
    height: 100vh;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 24px 14px;
    background: var(--surface);
    border-right: 1px solid var(--border);
    overflow-y: auto;
  }
  .brand {
    font-size: 1.4rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--accent);
    padding: 0 12px 18px;
  }
  .brand:hover {
    text-decoration: none;
  }
  .navlink {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: var(--radius-s);
    color: var(--text);
    font-weight: 500;
  }
  .navlink:hover {
    background: var(--surface-2);
    text-decoration: none;
  }
  .navlink.active {
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 650;
  }
  .later {
    margin-top: 14px;
    border-top: 1px solid var(--border);
    padding-top: 10px;
  }
  .navlink.disabled {
    justify-content: space-between;
    color: var(--muted);
    cursor: default;
  }
  .navlink.disabled:hover {
    background: none;
  }
  .tag {
    font-size: 0.7rem;
    border: 1px solid var(--border-strong);
    border-radius: 99px;
    padding: 1px 8px;
  }
  .foot {
    margin-top: auto;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding-top: 16px;
  }
  .who {
    padding: 0 12px 6px;
    overflow-wrap: anywhere;
  }
  .main {
    padding: 32px 40px 56px;
    min-width: 0;
    max-width: 1280px;
    width: 100%;
  }
  .tabbar {
    display: none;
  }
  .progress {
    position: fixed;
    inset: 0 0 auto 0;
    height: 3px;
    background: var(--accent);
    z-index: 200;
    animation: grow 1.2s ease-out forwards;
    transform-origin: left;
  }
  @keyframes grow {
    from {
      transform: scaleX(0.05);
    }
    to {
      transform: scaleX(0.9);
    }
  }

  @media (max-width: 819px) {
    .shell {
      grid-template-columns: minmax(0, 1fr);
    }
    .sidebar {
      display: none;
    }
    .main {
      padding: 20px 16px calc(var(--tabbar-height) + 28px);
    }
    .tabbar {
      position: fixed;
      inset: auto 0 0 0;
      height: var(--tabbar-height);
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      background: var(--surface);
      border-top: 1px solid var(--border);
      padding-bottom: env(safe-area-inset-bottom);
      z-index: 50;
    }
    .tabbar a {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      font-size: 0.72rem;
      color: var(--muted);
    }
    .tabbar a:hover {
      text-decoration: none;
    }
    .tabbar a.active {
      color: var(--accent);
      font-weight: 650;
    }
  }
</style>
