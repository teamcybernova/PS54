import { useState } from "react";
import { Routes, Route, Link } from "react-router-dom";
import Sidebar from "./components/Sidebar.jsx";
import Countdown from "./components/Countdown.jsx";
import Toast from "./components/Toast.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Bins from "./pages/Bins.jsx";
import BinDetails from "./pages/BinDetails.jsx";
import Analytics from "./pages/Analytics.jsx";
import MapPage from "./pages/MapPage.jsx";
import Login from "./pages/Login.jsx";
import FleetPage from "./fleet/FleetPage.jsx";
import { FleetProvider } from "./fleet/FleetContext.jsx";
import "./fleet/Fleet.css";
import { setLanguage, t } from "./i18n/index.js";
import { useData } from "./services/DataContext.jsx";

const USER_KEY = "user";
const savedUser = () => {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
};

export default function App() {
  const { ready, error, refresh } = useData();
  const [user, setUser] = useState(savedUser);
  const [choosing, setChoosing] = useState(false);

  if (!user || choosing) {
    return (
      <Login
        initial={user}
        onLogin={(next) => {
          localStorage.setItem(USER_KEY, JSON.stringify(next));
          setUser(next);
          setChoosing(false);
        }}
      />
    );
  }
  setLanguage(user.code);

  return (
    <FleetProvider>
      <div className="layout">
        <Sidebar onChangeUser={() => setChoosing(true)} />
        <main>
          {error && (
            <div className="banner" role="alert">
              <span>{error}{ready && ` ${t("outOfDate")}`}</span>
              <button className="button" onClick={refresh}>{t("tryAgain")}</button>
            </div>
          )}
          {!ready && !error && <p className="muted">{t("loading")}</p>}
          {ready && !error && (
            <div className="top-bar">
              <strong>{t("hello", { name: user.name })}</strong>
              <Countdown />
            </div>
          )}
          {ready && (
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/bins" element={<Bins />} />
              <Route path="/bins/:id" element={<BinDetails />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/map" element={<MapPage />} />
              <Route path="/fleet" element={<FleetPage />} />
              <Route path="*" element={<p>{t("noPage")} <Link to="/">{t("goDashboard")}</Link></p>} />
            </Routes>
          )}
        </main>
        <Toast />
      </div>
    </FleetProvider>
  );
}
