import { useEffect, useState } from "react";
import { api, downloadCsv, money } from "../api";
import { Filters, queryString, useDefaultFilters } from "../components/Filters";

const GROUPS = [
  ["referrer_host", "Referrer host"],
  ["utm_source", "UTM source"],
  ["utm_medium", "UTM medium"],
  ["utm_campaign", "UTM campaign"],
  ["subid1", "Sub ID 1"],
];

export function SourcesPage() {
  const [filters, setFilters] = useState(useDefaultFilters);
  const [links, setLinks] = useState([]);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/links").then((payload) => setLinks(payload.links)).catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    const handle = setTimeout(() => {
      api(`/api/reports/sources?${queryString(filters)}`)
        .then((payload) => {
          setReport(payload);
          setError("");
        })
        .catch((err) => setError(err.message));
    }, 150);
    return () => clearTimeout(handle);
  }, [filters]);

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Sources</h1>
          <p className="muted">Clicks, uniques, conversions, and revenue by referrer and campaign fields.</p>
        </div>
        <button className="btn" type="button" onClick={() => downloadCsv(`/api/export/sources.csv?${queryString(filters)}`, "sources.csv")}>Download CSV</button>
      </div>
      {error ? <div className="error">{error}</div> : null}
      <Filters value={filters} onChange={setFilters} links={links} />
      {!report ? <p className="muted">Loading report…</p> : (
        <div className="grid-2">
          {GROUPS.map(([key, title]) => (
            <article className="card" key={key}>
              <h2>{title}</h2>
              {report[key].length === 0 ? <p className="muted">No rows.</p> : (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Value</th><th>Clicks</th><th>Uniques</th><th>Conv.</th><th>Revenue</th></tr></thead>
                    <tbody>
                      {report[key].map((row) => (
                        <tr key={row.value}><td>{row.value}</td><td>{row.clicks}</td><td>{row.uniques}</td><td>{row.conversions}</td><td>{money(row.revenue)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
