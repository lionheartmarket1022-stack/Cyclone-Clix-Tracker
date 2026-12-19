import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { SeriesChart } from "../components/Chart";

const RANGES = [
  ["7d", "7d"],
  ["30d", "30d"],
  ["90d", "90d"],
  ["all", "All time"],
];

function stamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

function shareLabel(share) {
  return `${(Number(share || 0) * 100).toFixed(1)}%`;
}

function place(row) {
  const city = row.city || "Unknown";
  const region = row.region || "";
  const country = row.country || "Unknown";
  if (city === "Unknown" && !region && country === "Unknown") return "Unknown";
  return [city, region, country].filter(Boolean).join(", ");
}

function deviceLabel(row) {
  const parts = [row.device, row.browser].filter(Boolean);
  return parts.join(" · ") || "Unknown";
}

function ShareCell({ share }) {
  const width = Math.max(0, Math.min(100, Number(share || 0) * 100));
  return (
    <div className="share">
      <div className="share-bar" aria-hidden="true">
        <span style={{ width: `${width}%` }} />
      </div>
      <span>{shareLabel(share)}</span>
    </div>
  );
}

export function PublicStatsPage() {
  const { token } = useParams();
  const [range, setRange] = useState("30d");
  const [data, setData] = useState(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    fetch(`/api/public/stats/${encodeURIComponent(token)}?range=${encodeURIComponent(range)}`, {
      headers: { accept: "application/json" },
      credentials: "omit",
    })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.status === 404) {
          setMissing(true);
          setData(null);
          return;
        }
        if (!res.ok) {
          setMissing(false);
          setError(body?.error || "Could not load these stats.");
          return;
        }
        setMissing(false);
        setData(body);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load these stats.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, range]);

  useEffect(() => {
    const previous = document.title;
    document.title = data?.link?.name ? `${data.link.name} · CyClone Clix Tracker` : "CyClone Clix Tracker";
    return () => {
      document.title = previous;
    };
  }, [data]);

  const top = data?.countries?.[0] || null;

  return (
    <main className="public-stats">
      <img className="logo" src="/brand/logo.png" alt="CyClone Clix Tracker" />
      {missing ? (
        <section className="card public-missing">
          <h1>Stats link not found or disabled</h1>
          <p className="muted">Ask the person who sent this link to share a new one.</p>
        </section>
      ) : null}
      {!missing && error ? <div className="error">{error}</div> : null}
      {!missing && loading && !data ? <p className="muted center">Loading stats…</p> : null}
      {!missing && data ? (
        <>
          <header className="public-head">
            <h1>{data.link.name}</h1>
            <p className="muted short-url">{data.link.short_url}</p>
          </header>
          <div className="range-row" role="group" aria-label="Date range">
            {RANGES.map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={range === id ? "btn" : "btn-ghost"}
                aria-pressed={range === id}
                onClick={() => setRange(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="muted small center">{data.from} to {data.to} UTC</p>
          <div className="stats public-kpis">
            <article className="card stat">
              <span className="muted">Total clicks</span>
              <strong>{data.totals.raw}</strong>
            </article>
            <article className="card stat good">
              <span className="muted">Unique visitors</span>
              <strong>{data.totals.unique}</strong>
            </article>
            <article className="card stat">
              <span className="muted">Top country</span>
              <strong>{top ? top.country : "—"}</strong>
              <span className="small muted">{top ? shareLabel(top.share) : "No traffic yet"}</span>
            </article>
          </div>
          <div className="card chart-card">
            <div className="row">
              <h2>Daily clicks</h2>
              <div className="legend">
                <span><i className="swatch" style={{ background: "#5BD571" }} /> Clicks</span>
                <span><i className="swatch" style={{ background: "#F9E535" }} /> Uniques</span>
              </div>
            </div>
            {data.totals.raw === 0 ? <p className="muted">No clicks in this range yet.</p> : null}
            <SeriesChart series={data.series} showRevenue={false} />
          </div>
          <div className="grid-2">
            <BreakdownCard
              title="Top countries"
              rows={data.countries}
              columns={["Country", "Clicks", "Uniques", "Share"]}
              render={(row) => (
                <tr key={row.country}>
                  <td>{row.country}</td>
                  <td>{row.clicks}</td>
                  <td>{row.uniques}</td>
                  <td><ShareCell share={row.share} /></td>
                </tr>
              )}
            />
            <BreakdownCard
              title="Top cities"
              rows={data.cities}
              columns={["Location", "Clicks", "Uniques", "Share"]}
              render={(row) => (
                <tr key={`${row.country}-${row.region || ""}-${row.city}`}>
                  <td>{place(row)}</td>
                  <td>{row.clicks}</td>
                  <td>{row.uniques}</td>
                  <td><ShareCell share={row.share} /></td>
                </tr>
              )}
            />
          </div>
          <article className="card" style={{ marginTop: 12 }}>
            <h2>Recent traffic</h2>
            {data.recent_clicks.length === 0 ? <p className="muted">No traffic in this range yet.</p> : (
              <div className="traffic-list">
                <div className="traffic-head"><span>Time</span><span>Location</span><span>Device</span></div>
                {data.recent_clicks.map((row, index) => (
                  <div className="traffic-row" key={`${row.ts}-${index}`}>
                    <div>
                      {stamp(row.ts)}
                      {row.is_unique ? <div><span className="badge">Unique</span></div> : null}
                    </div>
                    <div>{place(row)}</div>
                    <div className="traffic-device">{deviceLabel(row)}</div>
                  </div>
                ))}
              </div>
            )}
          </article>
        </>
      ) : null}
    </main>
  );
}

function BreakdownCard({ title, rows, columns, render }) {
  return (
    <article className="card">
      <h2>{title}</h2>
      {!rows?.length ? <p className="muted">Nothing in this range yet.</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr>{columns.map((col) => <th key={col}>{col}</th>)}</tr></thead>
            <tbody>{rows.map(render)}</tbody>
          </table>
        </div>
      )}
    </article>
  );
}
