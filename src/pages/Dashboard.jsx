import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, money, percent } from "../api";
import { SeriesChart } from "../components/Chart";
import { Filters, queryString, useDefaultFilters } from "../components/Filters";

export function DashboardPage() {
  const [filters, setFilters] = useState(useDefaultFilters);
  const [links, setLinks] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/links").then((payload) => setLinks(payload.links)).catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    const handle = setTimeout(() => {
      api(`/api/dashboard?${queryString(filters)}`)
        .then((payload) => {
          setData(payload);
          setError("");
        })
        .catch((err) => setError(err.message));
    }, 150);
    return () => clearTimeout(handle);
  }, [filters]);

  const totals = data?.totals;
  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="muted">Same destination for every visitor. Totals refresh when you change the range.</p>
        </div>
        <Link className="btn" to="/links/new">New link</Link>
      </div>
      {error ? <div className="error">{error}</div> : null}
      <Filters value={filters} onChange={setFilters} links={links} />
      <div className="stats">
        <article className="card stat"><span className="muted">Raw clicks</span><strong>{totals ? totals.raw : "–"}</strong></article>
        <article className="card stat good"><span className="muted">Unique</span><strong>{totals ? totals.unique : "–"}</strong></article>
        <article className="card stat"><span className="muted">Conversions</span><strong>{totals ? totals.conversions : "–"}</strong></article>
        <article className="card stat"><span className="muted">Revenue</span><strong>{totals ? money(totals.revenue) : "–"}</strong></article>
        <article className="card stat"><span className="muted">Conv. rate</span><strong>{totals ? percent(totals.conversion_rate) : "–"}</strong></article>
        <article className="card stat"><span className="muted">EPC</span><strong>{totals ? money(totals.epc) : "–"}</strong></article>
      </div>
      <div className="card chart-card">
        <div className="row">
          <h2>Daily trend</h2>
          <div className="legend">
            <span><i className="swatch" style={{ background: "#5BD571" }} /> Clicks</span>
            <span><i className="swatch" style={{ background: "#F9E535" }} /> Revenue</span>
          </div>
        </div>
        {data ? <SeriesChart series={data.series} /> : <p className="muted">Loading chart…</p>}
      </div>
      <div className="grid-2">
        <ListCard title="Top links" rows={data?.top_links} render={(row) => (
          <tr key={row.id}><td><Link to={`/links/${row.id}`}>{row.name}</Link><div className="small muted">/l/{row.slug}</div></td><td>{row.clicks}</td><td>{money(row.revenue)}</td></tr>
        )} columns={["Link", "Clicks", "Revenue"]} />
        <ListCard title="Top countries" rows={data?.top_countries} render={(row) => (
          <tr key={row.value}><td>{row.value}</td><td>{row.clicks}</td><td>{row.uniques}</td></tr>
        )} columns={["Country", "Clicks", "Uniques"]} />
        <ListCard title="Top sources" rows={data?.top_sources} render={(row) => (
          <tr key={row.value}><td>{row.value}</td><td>{row.clicks}</td><td>{money(row.revenue)}</td></tr>
        )} columns={["Source", "Clicks", "Revenue"]} />
      </div>
    </section>
  );
}

function ListCard({ title, rows, columns, render }) {
  return (
    <article className="card">
      <h2>{title}</h2>
      {!rows ? <p className="muted">Loading…</p> : rows.length === 0 ? <p className="muted">Nothing in this range yet.</p> : (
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
