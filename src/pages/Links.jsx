import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, copyText, money } from "../api";

export function LinksPage() {
  const [links, setLinks] = useState(null);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState("");

  useEffect(() => {
    api("/api/links").then((payload) => setLinks(payload.links)).catch((err) => setError(err.message));
  }, []);

  async function copyClientStats(link) {
    try {
      await copyText(`${window.location.origin}/s/${link.public_stats_token}`);
      setCopiedId(link.id);
      setTimeout(() => setCopiedId((current) => (current === link.id ? "" : current)), 2000);
    } catch (err) {
      setError(err.message || "Could not copy the stats link.");
    }
  }

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Links</h1>
          <p className="muted">Short links and rotators. The public URL hides the real destination.</p>
        </div>
        <Link className="btn" to="/links/new">New link</Link>
      </div>
      {error ? <div className="error">{error}</div> : null}
      {!links ? <p className="muted">Loading links…</p> : links.length === 0 ? (
        <div className="card"><p>No links yet. Create a branded slug and point it at an https destination.</p></div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Slug</th><th>Type</th><th>Clicks</th><th>Conv.</th><th>Revenue</th><th>Status</th><th>Share</th></tr>
            </thead>
            <tbody>
              {links.map((link) => (
                <tr key={link.id}>
                  <td><Link to={`/links/${link.id}`}>{link.name}</Link></td>
                  <td>/l/{link.slug}</td>
                  <td>{link.type === "rotator" ? link.rotation_mode.replaceAll("_", " ") : "redirect"}</td>
                  <td>{link.clicks}</td>
                  <td>{link.conversions}</td>
                  <td>{money(link.revenue)}</td>
                  <td>
                    <span className="badge">{link.is_active ? "Active" : "Paused"}</span>
                    {link.network_warning_ack ? <span className="badge warn">Network warning acknowledged</span> : null}
                  </td>
                  <td>
                    {link.public_stats_enabled && link.public_stats_token ? (
                      <button className="btn-ghost btn-small" type="button" onClick={() => copyClientStats(link)}>
                        {copiedId === link.id ? "Copied" : "Copy client stats"}
                      </button>
                    ) : (
                      <span className="muted small">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
