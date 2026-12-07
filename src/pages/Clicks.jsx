import { useEffect, useState } from "react";
import { api, downloadCsv, money, stamp } from "../api";
import { Filters, queryString, useDefaultFilters } from "../components/Filters";

export function ClicksPage() {
  const [filters, setFilters] = useState(useDefaultFilters);
  const [links, setLinks] = useState([]);
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const limit = 50;

  useEffect(() => {
    api("/api/links").then((payload) => setLinks(payload.links)).catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    const handle = setTimeout(() => {
      api(`/api/clicks?${queryString(filters)}&limit=${limit}&offset=${page * limit}`)
        .then((payload) => {
          setData(payload);
          setError("");
        })
        .catch((err) => setError(err.message));
    }, 150);
    return () => clearTimeout(handle);
  }, [filters, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / limit)) : 1;
  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Clicks</h1>
          <p className="muted">Raw hits for the current filters. IP addresses are stored only as a hash.</p>
        </div>
        <button className="btn" type="button" onClick={() => downloadCsv(`/api/export/clicks.csv?${queryString(filters)}`, "clicks.csv")}>Download CSV</button>
      </div>
      {error ? <div className="error">{error}</div> : null}
      <Filters value={filters} onChange={(next) => { setPage(0); setFilters(next); }} links={links} />
      {!data ? <p className="muted">Loading clicks…</p> : (
        <>
          <p className="small muted">{data.total} matching clicks</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Time</th><th>Link</th><th>Place</th><th>Device</th><th>Source</th><th>Unique</th><th>Bot</th><th>Revenue</th></tr>
              </thead>
              <tbody>
                {data.clicks.map((click) => (
                  <tr key={click.id}>
                    <td>{stamp(click.ts)}</td>
                    <td>{click.link_slug}<div className="small muted">{click.destination_label || (click.used_fallback ? "Fallback" : "")}</div></td>
                    <td>{[click.city, click.country].filter(Boolean).join(", ") || "—"}</td>
                    <td>{click.device}<div className="small muted">{click.browser}</div></td>
                    <td>{click.utm_source || click.referrer_host || "—"}</td>
                    <td>{click.is_unique ? "Yes" : "No"}</td>
                    <td>{click.is_bot ? "Yes" : "No"}</td>
                    <td>{click.converted ? money(click.revenue) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn-ghost" type="button" disabled={page === 0} onClick={() => setPage((n) => n - 1)}>Previous</button>
            <span className="muted">Page {page + 1} of {pages}</span>
            <button className="btn-ghost" type="button" disabled={page + 1 >= pages} onClick={() => setPage((n) => n + 1)}>Next</button>
          </div>
        </>
      )}
    </section>
  );
}
