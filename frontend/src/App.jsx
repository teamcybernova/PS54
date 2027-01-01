import { useState } from "react";
import { Routes, Route, Link } from "react-router-dom";
import Sidebar from "./components/Sidebar.jsx";
import Countdown from "./components/Countdown.jsx";
import { Loading } from "./components/States.jsx";
import Toast from "./components/Toast.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Bins from "./pages/Bins.jsx";
import BinDetails from "./pages/BinDetails.jsx";
import Analytics from "./pages/Analytics.jsx";
import DemoPage from "./pages/DemoPage.jsx";
import ImpactPage from "./pages/ImpactPage.jsx";
import MapPage from "./pages/MapPage.jsx";
import QrPage from "./pages/QrPage.jsx";
import ReportsPage from "./pages/ReportsPage.jsx";
import ReviewsPage from "./pages/ReviewsPage.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";
import DriverPage from "./pages/DriverPage.jsx";
import Login from "./pages/Login.jsx";
import FleetPage from "./fleet/FleetPage.jsx";
import AwayAlerts from "./fleet/AwayAlerts.jsx";
import { ChecklistAlerts } from "./fleet/Checklists.jsx";
import { FleetProvider } from "./fleet/FleetContext.jsx";
import { setLanguage, t } from "./i18n/index.js";
import { loadForDriver, loadForHandler } from "./services/api.js";
import { useAuth } from "./services/AuthContext.jsx";
import { DataProvider, useData } from "./services/DataContext.jsx";

const LANGUAGE_KEY = "language";

export default function App() {
  const { user } = useAuth();
  const [language, chooseLanguage] = useState(() => localStorage.getItem(LANGUAGE_KEY) ?? "en");
  const [choosing, setChoosing] = useState(false);

  setLanguage(language);
  if (user === undefined) return <Loading />;
  if (!user || choosing) {
    return (
      <Login
        language={language}
        onLanguage={(code) => {
          localStorage.setItem(LANGUAGE_KEY, code);
          chooseLanguage(code);
        }}
        onDone={() => setChoosing(false)}
      />
    );
  }

  // The backend checks the role again on every call, so this only chooses what to show.
  const isDriver = user.role === "driver";
  return (
    <DataProvider key={user.username} load={isDriver ? loadForDriver : loadForHandler}>
      {isDriver
        ? <DriverPage language={language} onChangeLanguage={() => setChoosing(true)} />
        : <HandlerPages user={user} onChangeLanguage={() => setChoosing(true)} />}
    </DataProvider>
  );
}

function HandlerPages({ user, onChangeLanguage }) {
  const { ready, error, refresh } = useData();
  return (
    <FleetProvider>
      <div className="layout">
        <Sidebar onChangeLanguage={onChangeLanguage} />
        <main>
          {error && (
            <div className="banner" role="alert">
              <span>{error}{ready && ` ${t("outOfDate")}`}</span>
              <button className="button" onClick={refresh}>{t("tryAgain")}</button>
            </div>
          )}
          {!ready && !error && <Loading />}
          {ready && <AwayAlerts />}
          {ready && <ChecklistAlerts />}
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
              <Route path="/reviews" element={<ReviewsPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/demo" element={<DemoPage />} />
              <Route path="/impact" element={<ImpactPage />} />
              <Route path="/qr-codes" element={<QrPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<p>{t("noPage")} <Link to="/">{t("goDashboard")}</Link></p>} />
            </Routes>
          )}
        </main>
        <Toast />
      </div>
    </FleetProvider>
  );
}
