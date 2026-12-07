import { utcDay } from "../api";

export function Filters({ value, onChange, links = [] }) {
  function set(partial) {
    onChange({ ...value, ...partial });
  }
  return (
    <div className="filters">
      <label>
        From
        <input type="date" value={value.from} onChange={(e) => set({ from: e.target.value })} />
      </label>
      <label>
        To
        <input type="date" value={value.to} onChange={(e) => set({ to: e.target.value })} />
      </label>
      <label>
        Link
        <select value={value.link_id} onChange={(e) => set({ link_id: e.target.value })}>
          <option value="">All links</option>
          {links.map((link) => (
            <option key={link.id} value={link.id}>{link.name}</option>
          ))}
        </select>
      </label>
      <label>
        Country
        <input value={value.country} maxLength={2} placeholder="US" onChange={(e) => set({ country: e.target.value.toUpperCase() })} />
      </label>
      <label>
        Source
        <input value={value.source} placeholder="utm or host" onChange={(e) => set({ source: e.target.value })} />
      </label>
      <label>
        Device
        <select value={value.device} onChange={(e) => set({ device: e.target.value })}>
          <option value="">Any</option>
          <option value="desktop">Desktop</option>
          <option value="mobile">Mobile</option>
          <option value="tablet">Tablet</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={value.bots} onChange={(e) => set({ bots: e.target.checked })} />
        <span>Include bots</span>
      </label>
      <div className="row">
        <button className="btn-ghost" type="button" onClick={() => set({ from: utcDay(0), to: utcDay(0) })}>Today</button>
        <button className="btn-ghost" type="button" onClick={() => set({ from: utcDay(-6), to: utcDay(0) })}>7 days</button>
        <button className="btn-ghost" type="button" onClick={() => set({ from: utcDay(-29), to: utcDay(0) })}>30 days</button>
      </div>
    </div>
  );
}

export function useDefaultFilters() {
  return {
    from: utcDay(-29),
    to: utcDay(0),
    link_id: "",
    country: "",
    source: "",
    device: "",
    bots: false,
  };
}

export function queryString(filters) {
  const params = new URLSearchParams();
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.link_id) params.set("link_id", filters.link_id);
  if (filters.country && filters.country.length === 2) params.set("country", filters.country);
  if (filters.source) params.set("source", filters.source);
  if (filters.device) params.set("device", filters.device);
  if (filters.bots) params.set("bots", "1");
  return params.toString();
}
