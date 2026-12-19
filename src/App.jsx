import { useEffect, useState } from "react";
import { BrowserRouter, NavLink, Navigate, Outlet, Route, Routes, useNavigate } from "react-router-dom";
import { api } from "./api";
import { LoginPage } from "./pages/Login";
import { DashboardPage } from "./pages/Dashboard";
import { LinksPage } from "./pages/Links";
import { LinkEditPage } from "./pages/LinkEdit";
import { ClicksPage } from "./pages/Clicks";
import { SourcesPage } from "./pages/Sources";
import { SettingsPage } from "./pages/Settings";
import { PublicStatsPage } from "./pages/PublicStats";

function Shell() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");

  useEffect(() => {
    api("/api/me")
      .then((me) => {
        setEmail(me.email);
        setReady(true);
      })
      .catch(() => navigate("/login", { replace: true }));
  }, [navigate]);

  async function logout() {
    await api("/api/auth/logout", { method: "POST", body: {} });
    navigate("/login", { replace: true });
  }

  if (!ready) {
    return <div className="login-wrap"><p className="muted">Checking your session…</p></div>;
  }

  const item = ({ isActive }) => (isActive ? "active" : undefined);
  return (
    <div className="shell">
      {open ? <div className="backdrop" onClick={() => setOpen(false)} /> : null}
      <aside className={open ? "nav open" : "nav"}>
        <img className="logo compact" src="/brand/logo.png" alt="CyClone Clix Tracker" />
        <NavLink to="/" className={item} onClick={() => setOpen(false)}>Dashboard</NavLink>
        <NavLink to="/links" className={item} onClick={() => setOpen(false)}>Links</NavLink>
        <NavLink to="/clicks" className={item} onClick={() => setOpen(false)}>Clicks</NavLink>
        <NavLink to="/reports/sources" className={item} onClick={() => setOpen(false)}>Sources</NavLink>
        <NavLink to="/settings" className={item} onClick={() => setOpen(false)}>Settings</NavLink>
        <div className="spacer" />
        <p className="small muted">{email}</p>
        <button className="linkish" type="button" onClick={logout}>Log out</button>
      </aside>
      <div className="main">
        <div className="topbar">
          <button className="btn-secondary" type="button" onClick={() => setOpen(true)}>Menu</button>
          <strong>CyClone Clix Tracker</strong>
        </div>
        <Outlet />
      </div>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        {/* Outside Shell so a missing stats link never bounces to /login. */}
        <Route path="/s/:token" element={<PublicStatsPage />} />
        <Route element={<Shell />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/links" element={<LinksPage />} />
          <Route path="/links/new" element={<LinkEditPage />} />
          <Route path="/links/:id" element={<LinkEditPage />} />
          <Route path="/clicks" element={<ClicksPage />} />
          <Route path="/reports/sources" element={<SourcesPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
