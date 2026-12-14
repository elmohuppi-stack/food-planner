<script lang="ts">
  import { page } from '$app/state';
</script>

<svelte:head><title>Fehler – MyFood</title></svelte:head>

<div class="wrap">
  <div class="card stack pad-l">
    <h1>{page.status === 404 ? 'Seite nicht gefunden' : 'Hier ist etwas schiefgelaufen'}</h1>
    <p class="muted">
      {page.status === 404
        ? 'Diese Adresse gibt es nicht. Vielleicht wurde der Eintrag gelöscht.'
        : (page.error?.message ?? 'Unbekannter Fehler.')}
    </p>
    <div class="row">
      <a class="btn btn-primary" href="/">Zum Dashboard</a>
      <button class="btn" onclick={() => location.reload()}>Seite neu laden</button>
    </div>
  </div>
</div>

<style>
  .wrap {
    max-width: 520px;
    margin: 12vh auto;
    padding: 0 16px;
  }
</style>
