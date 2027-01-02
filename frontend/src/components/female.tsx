const nf = new Intl.NumberFormat("en-US");

/** The female students among a figure, shown under it. Left out when the figure itself is 0 (`of`). */
export function Female({ n, of }: { n: number | null | undefined; of?: number | string | null }) {
  if (n === null || n === undefined || of === 0 || of === null) return null;
  return <span className="block whitespace-nowrap text-[11px] font-normal leading-tight text-fg-muted">♀ {nf.format(n)}</span>;
}
