import { useEffect, useState } from "react";
import { api } from "../api";

export function SettingsPage() {
  const [settings, setSettings] = useState(null);
  const [text, setText] = useState("");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/settings").then((payload) => {
      setSettings(payload);
      setText(payload.disclosure_default_text);
    }).catch((err) => setError(err.message));
  }, []);

  async function saveText(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    try {
      const payload = await api("/api/settings", { method: "PUT", body: { disclosure_default_text: text } });
      setSettings(payload);
      setMessage("Default disclosure saved.");
    } catch (err) {
      setError(err.message);
    }
  }

  async function savePassword(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (next !== confirm) {
      setError("New password and confirmation do not match.");
      return;
    }
    try {
      await api("/api/auth/password", { method: "POST", body: { current_password: current, new_password: next } });
      setCurrent("");
      setNext("");
      setConfirm("");
      setMessage("Password updated.");
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="muted">One operator. Password recovery is a later item; re-seed from the environment if you are locked out.</p>
        </div>
      </div>
      {error ? <div className="error">{error}</div> : null}
      {message ? <div className="ok">{message}</div> : null}
      <form className="card stack" onSubmit={saveText} style={{ marginBottom: 16 }}>
        <h2>Default disclosure</h2>
        <p className="small muted">Used when a link turns disclosure on and does not set its own text. The page is the same for every visitor.</p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} required />
        <button className="btn" type="submit">Save disclosure</button>
      </form>
      <article className="card stack" style={{ marginBottom: 16 }}>
        <h2>Postback and pixel</h2>
        <p className="small muted">
          {settings?.postback_configured
            ? "The postback secret is configured and shown masked. The full value stays in POSTBACK_SECRET."
            : "POSTBACK_SECRET is missing, so the template still has a placeholder."}
          {" "}For ClickBank set the link param to tid. The network replaces {"{tid}"} with the click id and {"{amount}"} with the sale. Add {"&txid={txid}"} when it sends an order id.
        </p>
        <p className="small muted">Postback</p>
        <code>{settings?.postback_template || "Loading…"}</code>
        <p className="small muted">Pixel. {"{click_id}"} is the short id from the hop, or the click UUID.</p>
        <code>{settings?.pixel_template || ""}</code>
      </article>
      <form className="card stack" onSubmit={savePassword}>
        <h2>Change password</h2>
        <label>Current password<input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" /></label>
        <label>New password<input type="password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} autoComplete="new-password" /></label>
        <label>Confirm new password<input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={8} autoComplete="new-password" /></label>
        <button className="btn" type="submit">Update password</button>
      </form>
    </section>
  );
}
