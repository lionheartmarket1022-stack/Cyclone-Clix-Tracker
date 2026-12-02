export function SeriesChart({ series }) {
  const width = 720;
  const height = 240;
  const pad = 28;
  if (!series?.length) return <p className="muted">No clicks in this range yet.</p>;
  const maxRaw = Math.max(1, ...series.map((row) => row.raw));
  const maxRev = Math.max(1, ...series.map((row) => row.revenue));
  const xAt = (index) => pad + (series.length === 1 ? (width - pad * 2) / 2 : (index * (width - pad * 2)) / (series.length - 1));
  const yRaw = (value) => height - pad - (value / maxRaw) * (height - pad * 2);
  const yRev = (value) => height - pad - (value / maxRev) * (height - pad * 2);
  const rawLine = series.map((row, index) => `${xAt(index)},${yRaw(row.raw)}`).join(" ");
  const barWidth = Math.max(3, ((width - pad * 2) / Math.max(series.length, 1)) * 0.55);
  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Clicks and revenue over time">
      <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="#004E0D" />
      {series.map((row, index) => {
        const x = xAt(index);
        const y = yRev(row.revenue);
        return (
          <rect key={`${row.day}-rev`} x={x - barWidth / 2} y={y} width={barWidth} height={Math.max(0, height - pad - y)} fill="#F9E535" opacity="0.85">
            <title>{`${row.day}: ${row.revenue.toFixed(2)} revenue`}</title>
          </rect>
        );
      })}
      <polyline points={rawLine} fill="none" stroke="#5BD571" strokeWidth="3" />
      {series.map((row, index) => (
        <circle key={row.day} cx={xAt(index)} cy={yRaw(row.raw)} r="3.2" fill="#5BD571">
          <title>{`${row.day}: ${row.raw} clicks`}</title>
        </circle>
      ))}
    </svg>
  );
}
