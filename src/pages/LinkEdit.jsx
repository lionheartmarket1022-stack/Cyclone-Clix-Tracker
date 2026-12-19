import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, copyText, money } from "../api";

function blankDest() {
  return { label: "", url: "", weight: 1, click_cap: "", is_active: true };
}

const empty = {
  name: "",
  slug: "",
  type: "redirect",
  redirect_status: 302,
  rotation_mode: "round_robin",
  fallback_url: "",
  disclosure_enabled: false,
  disclosure_text: "",
  network_warning_ack: false,
  bot_filter_enabled: true,
  is_active: true,
  public_stats_enabled: false,
  destinations: [blankDest()],
};

export function LinkEditPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(empty);
  const [link, setLink] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statsNote, setStatsNote] = useState("");

  useEffect(() => {
    if (!id) return;
    api(`/api/links/${id}`)
      .then((payload) => {
        setLink(payload.link);
        setForm({
          name: payload.link.name,
          slug: payload.link.slug,
          type: payload.link.type,
          redirect_status: payload.link.redirect_status,
          rotation_mode: payload.link.rotation_mode || "round_robin",
          fallback_url: payload.link.fallback_url || "",
          disclosure_enabled: payload.link.disclosure_enabled,
          disclosure_text: payload.link.disclosure_text || "",
          network_warning_ack: payload.link.network_warning_ack,
          bot_filter_enabled: payload.link.bot_filter_enabled,
          is_active: payload.link.is_active,
          public_stats_enabled: payload.link.public_stats_enabled,
          destinations: payload.link.destinations.map((dest) => ({
            id: dest.id,
            label: dest.label || "",
            url: dest.url,
            weight: dest.weight,
            click_cap: dest.click_cap ?? "",
            is_active: dest.is_active,
          })),
        });
      })
      .catch((err) => setError(err.message));
  }, [id]);

  function setField(key, value) {
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === "type" && value === "redirect") next.destinations = current.destinations.slice(0, 1);
      if (key === "type" && value === "rotator" && current.destinations.length < 2) {
        next.destinations = [...current.destinations, blankDest()];
      }
      return next;
    });
  }

  function setDest(index, key, value) {
    setForm((current) => {
      const destinations = current.destinations.map((dest, i) => (i === index ? { ...dest, [key]: value } : dest));
      return { ...current, destinations };
    });
  }

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const payload = {
      ...form,
      redirect_status: Number(form.redirect_status),
      fallback_url: form.fallback_url || null,
      disclosure_text: form.disclosure_text || null,
      public_stats_enabled: form.public_stats_enabled,
      destinations: form.destinations.map((dest) => ({
        ...dest,
        weight: Number(dest.weight || 1),
        click_cap: dest.click_cap === "" ? null : Number(dest.click_cap),
      })),
    };
    try {
      const saved = id
        ? await api(`/api/links/${id}`, { method: "PUT", body: payload })
        : await api("/api/links", { method: "POST", body: payload });
      navigate(`/links/${saved.link.id}`, { replace: true });
      setLink(saved.link);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function statsUrl(token) {
    return `${window.location.origin}/s/${token}`;
  }

  async function onTogglePublicStats(enabled) {
    setField("public_stats_enabled", enabled);
    setStatsNote("");
    if (!id || !link) return;
    setBusy(true);
    setError("");
    try {
      const saved = await api(`/api/links/${id}`, {
        method: "PUT",
        body: {
          name: link.name,
          slug: link.slug,
          type: link.type,
          redirect_status: link.redirect_status,
          rotation_mode: link.rotation_mode,
          fallback_url: link.fallback_url,
          disclosure_enabled: link.disclosure_enabled,
          disclosure_text: link.disclosure_text,
          network_warning_ack: link.network_warning_ack,
          bot_filter_enabled: link.bot_filter_enabled,
          is_active: link.is_active,
          public_stats_enabled: enabled,
          destinations: link.destinations.map((dest) => ({
            id: dest.id,
            label: dest.label,
            url: dest.url,
            weight: dest.weight,
            click_cap: dest.click_cap,
            is_active: dest.is_active,
          })),
        },
      });
      setLink(saved.link);
      setField("public_stats_enabled", saved.link.public_stats_enabled);
    } catch (err) {
      setField("public_stats_enabled", !enabled);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onCopyStats() {
    if (!link?.public_stats_token) return;
    try {
      await copyText(statsUrl(link.public_stats_token));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      setError(err.message || "Could not copy the stats link.");
    }
  }

  async function onRotateStats() {
    if (!id) return;
    if (!window.confirm("Regenerate the client stats link? The current URL will stop working immediately.")) return;
    setBusy(true);
    setError("");
    setStatsNote("");
    try {
      const saved = await api(`/api/links/${id}/public-stats/rotate`, { method: "POST", body: {} });
      setLink(saved.link);
      setCopied(false);
      setStatsNote("New link ready. The previous URL no longer works.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!id) return;
    if (!window.confirm("Delete this link and its click history? This cannot be undone.")) return;
    setBusy(true);
    try {
      await api(`/api/links/${id}`, { method: "DELETE" });
      navigate("/links");
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>{id ? form.name || "Edit link" : "New link"}</h1>
          <p className="muted">Every visitor, including crawlers, is sent to the same destination. This does not swap pages by visitor type.</p>
        </div>
        <Link className="btn-ghost" to="/links">Back to links</Link>
      </div>
      {error ? <div className="error">{error}</div> : null}
      {link?.snippets ? (
        <div className="grid-2" style={{ marginBottom: 16 }}>
          <article className="card">
            <h2>Public URL</h2>
            <code>{link.snippets.public_url}</code>
            <p className="small muted">Clicks {link.clicks} · uniques {link.uniques} · conversions {link.conversions} · revenue {money(link.revenue)}</p>
            {link.network_warning_ack ? <span className="badge warn">Network warning acknowledged</span> : null}
          </article>
          <article className="card">
            <h2>Conversion endpoints</h2>
            <p className="small muted">Pixel (one fire per click)</p>
            <code>{link.snippets.pixel}</code>
            <p className="small muted">Postback secret is {link.snippets.postback_configured ? "configured" : "not configured"}.</p>
            <code>{link.snippets.postback}</code>
          </article>
        </div>
      ) : null}
      <article className="card" style={{ marginBottom: 16 }}>
        <h2>Client stats link</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={form.public_stats_enabled}
            disabled={busy}
            onChange={(e) => onTogglePublicStats(e.target.checked)}
          />
          <span>Allow anyone with this link to view read-only clicks and visitor locations</span>
        </label>
        {link?.public_stats_enabled && link.public_stats_token ? (
          <>
            <code>{statsUrl(link.public_stats_token)}</code>
            <div className="stats-actions">
              <button className="btn-secondary" type="button" onClick={onCopyStats}>{copied ? "Copied" : "Copy"}</button>
              <a className="btn-ghost" href={`/s/${link.public_stats_token}`} target="_blank" rel="noreferrer">Open preview</a>
              <button className="btn-ghost" type="button" onClick={onRotateStats} disabled={busy}>Regenerate link</button>
            </div>
            <p className="small muted">Clients see clicks and visitor locations only. Destinations, revenue, and other links stay private.</p>
            {statsNote ? <p className="ok">{statsNote}</p> : null}
          </>
        ) : (
          <p className="small muted">
            {form.public_stats_enabled && !id
              ? "Save the link to create the shareable URL."
              : "Off. The client page returns not found until you turn this on."}
          </p>
        )}
      </article>
      {link?.destinations?.length ? (
        <div className="card" style={{ marginBottom: 16 }}>
          <h2>Destination split</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Label</th><th>URL</th><th>Clicks</th><th>Uniques</th><th>Conv.</th><th>Revenue</th></tr></thead>
              <tbody>
                {link.destinations.map((dest) => (
                  <tr key={dest.id}>
                    <td>{dest.label || "—"}</td>
                    <td>{dest.url}</td>
                    <td>{dest.clicks}</td>
                    <td>{dest.uniques}</td>
                    <td>{dest.conversions}</td>
                    <td>{money(dest.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      <form className="card stack" onSubmit={onSubmit}>
        <div className="form-grid two">
          <label>Name<input value={form.name} onChange={(e) => setField("name", e.target.value)} required /></label>
          <label>Slug<input value={form.slug} onChange={(e) => setField("slug", e.target.value.toLowerCase())} required pattern="[a-z0-9][a-z0-9-]{0,46}[a-z0-9]" /></label>
          <label>Type
            <select value={form.type} onChange={(e) => setField("type", e.target.value)}>
              <option value="redirect">Direct redirect</option>
              <option value="rotator">Rotator</option>
            </select>
          </label>
          <label>Status
            <select value={form.redirect_status} onChange={(e) => setField("redirect_status", Number(e.target.value))}>
              <option value={302}>302 temporary</option>
              <option value={301}>301 permanent</option>
            </select>
          </label>
          {form.type === "rotator" ? (
            <label>Rotation
              <select value={form.rotation_mode} onChange={(e) => setField("rotation_mode", e.target.value)}>
                <option value="round_robin">Round robin</option>
                <option value="weighted">Weighted</option>
                <option value="split_test">Sticky split test</option>
              </select>
            </label>
          ) : null}
          <label>Fallback URL
            <input value={form.fallback_url} placeholder="https://" onChange={(e) => setField("fallback_url", e.target.value)} required={form.type === "rotator"} />
          </label>
        </div>
        <p className="small muted">Use 302 for rotators so browsers do not cache one slot. Public path: /l/{form.slug || "your-slug"}</p>
        {form.destinations.map((dest, index) => (
          <div className="dest" key={dest.id || index}>
            <strong>Destination {index + 1}</strong>
            <div className="form-grid two">
              <label>Label<input value={dest.label} onChange={(e) => setDest(index, "label", e.target.value)} /></label>
              <label>HTTPS URL<input value={dest.url} required placeholder="https://" onChange={(e) => setDest(index, "url", e.target.value)} /></label>
              {form.type === "rotator" ? (
                <label>Weight<input type="number" min="1" value={dest.weight} onChange={(e) => setDest(index, "weight", e.target.value)} /></label>
              ) : null}
              <label>Click cap<input type="number" min="1" placeholder="Unlimited" value={dest.click_cap} onChange={(e) => setDest(index, "click_cap", e.target.value)} /></label>
            </div>
            <label className="check">
              <input type="checkbox" checked={dest.is_active} onChange={(e) => setDest(index, "is_active", e.target.checked)} />
              <span>Active</span>
            </label>
            {form.type === "rotator" && form.destinations.length > 2 ? (
              <button className="btn-ghost" type="button" onClick={() => setForm((current) => ({ ...current, destinations: current.destinations.filter((_, i) => i !== index) }))}>Remove</button>
            ) : null}
          </div>
        ))}
        {form.type === "rotator" ? (
          <button className="btn-secondary" type="button" onClick={() => setForm((current) => ({ ...current, destinations: [...current.destinations, blankDest()] }))}>Add destination</button>
        ) : null}
        <label className="check">
          <input type="checkbox" checked={form.disclosure_enabled} onChange={(e) => setField("disclosure_enabled", e.target.checked)} />
          <span>Show a commission disclosure before the redirect. The same page is shown to every visitor.</span>
        </label>
        {form.disclosure_enabled ? (
          <label>Disclosure text
            <textarea value={form.disclosure_text} placeholder="Leave blank to use the default in Settings" onChange={(e) => setField("disclosure_text", e.target.value)} />
          </label>
        ) : null}
        <label className="check">
          <input type="checkbox" checked={form.bot_filter_enabled} onChange={(e) => setField("bot_filter_enabled", e.target.checked)} />
          <span>Flag known crawlers. They still follow this link; they are left out of caps and default totals.</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={form.is_active} onChange={(e) => setField("is_active", e.target.checked)} />
          <span>Link is active</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={form.network_warning_ack} onChange={(e) => setField("network_warning_ack", e.target.checked)} required />
          <span>I understand some affiliate networks prohibit cloaked or masked links. This link sends every visitor to the same destination.</span>
        </label>
        <div className="row">
          <button className="btn" type="submit" disabled={busy}>{busy ? "Saving…" : "Save link"}</button>
          {id ? <button className="btn-ghost" type="button" onClick={onDelete}>Delete</button> : null}
        </div>
      </form>
    </section>
  );
}
