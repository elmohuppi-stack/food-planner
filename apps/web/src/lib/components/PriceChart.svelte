<script lang="ts">
  import { date, euro } from '$lib/format';

  /** Mini-Liniendiagramm der Preisentwicklung (Cent je Packung, nach Datum aufsteigend). */
  let { points }: { points: { observedOn: string; priceCents: number }[] } = $props();

  const W = 220;
  const H = 56;
  const PAD = 6;

  const sorted = $derived([...points].sort((a, b) => a.observedOn.localeCompare(b.observedOn)));
  const coords = $derived.by(() => {
    if (sorted.length === 0) return [];
    const ys = sorted.map((p) => p.priceCents);
    const min = Math.min(...ys);
    const max = Math.max(...ys);
    const t0 = Date.parse(sorted[0]!.observedOn);
    const span = Date.parse(sorted[sorted.length - 1]!.observedOn) - t0;
    return sorted.map((p) => ({
      x: span === 0 ? W / 2 : PAD + ((Date.parse(p.observedOn) - t0) / span) * (W - 2 * PAD),
      y: max === min ? H / 2 : H - PAD - ((p.priceCents - min) / (max - min)) * (H - 2 * PAD),
      p,
    }));
  });
  const label = $derived(
    sorted.length === 0
      ? 'Keine Preise'
      : `Preisverlauf: ${sorted.map((p) => `${date(p.observedOn)} ${euro(p.priceCents)}`).join(', ')}`,
  );
</script>

{#if coords.length > 1}
  <svg viewBox="0 0 {W} {H}" width={W} height={H} role="img" aria-label={label}>
    <polyline
      points={coords.map((c) => `${c.x},${c.y}`).join(' ')}
      fill="none"
      stroke="var(--chart-1)"
      stroke-width="2"
      stroke-linejoin="round"
    />
    {#each coords as c (c.p.observedOn + c.p.priceCents)}
      <circle cx={c.x} cy={c.y} r="3" fill="var(--chart-1)"><title>{date(c.p.observedOn)}: {euro(c.p.priceCents)}</title></circle>
    {/each}
  </svg>
{:else}
  <span class="muted small">{coords.length === 1 ? 'Ein Preis erfasst' : 'Keine Preise'}</span>
{/if}
