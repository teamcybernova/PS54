import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./styles.css";
import "./fleet/Fleet.css";
import App from "./App.jsx";
import CitizenPage from "./pages/CitizenPage.jsx";
import TrackPage from "./pages/TrackPage.jsx";
import { AuthProvider } from "./services/AuthContext.jsx";
import { LocationProvider } from "./services/LocationContext.jsx";

// The page of a QR code and the page for following a report are for everybody, without a login. The first one
// asks for the location only when a report is sent.
const [, page] = window.location.pathname.split("/");
const PublicPage = { report: CitizenPage, track: TrackPage }[page];

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {PublicPage ? <PublicPage /> : <BrowserRouter>
      <AuthProvider>
        <LocationProvider>
          <App />
        </LocationProvider>
      </AuthProvider>
    </BrowserRouter>}
  </React.StrictMode>
);
