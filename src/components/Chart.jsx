export function SeriesChart({ series, showRevenue = true }) {
  const width = 720;
  const height = 240;
  const pad = 28;
  if (!series?.length) return <p className="muted">No clicks in this range yet.</p>;
  const maxRaw = Math.max(1, ...series.map((row) => Number(row.raw) || 0));
  const revenueOn = showRevenue && series.some((row) => row.revenue != null && Number.isFinite(Number(row.revenue)));
  const maxRev = revenueOn ? Math.max(1, ...series.map((row) => Number(row.revenue) || 0)) : 1;
  const xAt = (index) => pad + (series.length === 1 ? (width - pad * 2) / 2 : (index * (width - pad * 2)) / (series.length - 1));
  const yRaw = (value) => height - pad - (value / maxRaw) * (height - pad * 2);
  const yRev = (value) => height - pad - (value / maxRev) * (height - pad * 2);
  const rawLine = series.map((row, index) => `${xAt(index)},${yRaw(Number(row.raw) || 0)}`).join(" ");
  const uniqueLine = series.map((row, index) => `${xAt(index)},${yRaw(Number(row.uniques) || 0)}`).join(" ");
  const barWidth = Math.max(3, ((width - pad * 2) / Math.max(series.length, 1)) * 0.55);
  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={revenueOn ? "Clicks and revenue over time" : "Daily clicks"}>
      <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="#004E0D" />
      {revenueOn ? series.map((row, index) => {
        const x = xAt(index);
        const y = yRev(Number(row.revenue) || 0);
        return (
          <rect key={`${row.day}-rev`} x={x - barWidth / 2} y={y} width={barWidth} height={Math.max(0, height - pad - y)} fill="#F9E535" opacity="0.85">
            <title>{`${row.day}: ${(Number(row.revenue) || 0).toFixed(2)} revenue`}</title>
          </rect>
        );
      }) : (
        <polyline points={uniqueLine} fill="none" stroke="#F9E535" strokeWidth="3" />
      )}
      <polyline points={rawLine} fill="none" stroke="#5BD571" strokeWidth="3" />
      {series.map((row, index) => (
        <circle key={row.day} cx={xAt(index)} cy={yRaw(Number(row.raw) || 0)} r="3.2" fill="#5BD571">
          <title>{`${row.day}: ${row.raw} clicks`}</title>
        </circle>
      ))}
    </svg>
  );
}
