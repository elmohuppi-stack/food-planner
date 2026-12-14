<script lang="ts" module>
  import {
    ArcElement,
    BarController,
    BarElement,
    CategoryScale,
    Chart as ChartJS,
    DoughnutController,
    Legend,
    LinearScale,
    Tooltip,
    type ChartConfiguration,
  } from 'chart.js';

  ChartJS.register(
    ArcElement,
    BarController,
    BarElement,
    CategoryScale,
    DoughnutController,
    Legend,
    LinearScale,
    Tooltip,
  );
</script>

<script lang="ts">
  import { theme } from '$lib/theme.svelte';

  /** Dünner Chart.js-Wrapper: baut bei Änderung der Konfiguration oder des Designs neu auf. */
  let {
    config,
    label,
    height = 260,
  }: { config: ChartConfiguration; label: string; height?: number } = $props();

  let canvas = $state<HTMLCanvasElement>();

  $effect(() => {
    if (!canvas) return;
    void theme.value; // bei Designwechsel neu zeichnen
    const style = getComputedStyle(document.documentElement);
    const text = style.getPropertyValue('--text').trim() || '#1f2a24';
    const grid = style.getPropertyValue('--border').trim() || '#e4e0d6';
    const chart = new ChartJS(canvas, {
      ...config,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 250 },
        color: text,
        ...config.options,
        scales:
          config.type === 'doughnut'
            ? undefined
            : {
                x: { ticks: { color: text }, grid: { color: grid }, ...(config.options?.scales?.x ?? {}) },
                y: { ticks: { color: text }, grid: { color: grid }, beginAtZero: true, ...(config.options?.scales?.y ?? {}) },
              },
      },
    });
    return () => chart.destroy();
  });
</script>

<div class="wrap" style="height: {height}px" role="img" aria-label={label}>
  <canvas bind:this={canvas} aria-hidden="true"></canvas>
</div>

<style>
  .wrap {
    position: relative;
    width: 100%;
  }
</style>
