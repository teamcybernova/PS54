import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./styles.css";
import "./fleet/Fleet.css";
import App from "./App.jsx";
import CitizenPage from "./pages/CitizenPage.jsx";
import { AuthProvider } from "./services/AuthContext.jsx";
import { LocationProvider } from "./services/LocationContext.jsx";

// The page of a QR code is for everybody: no login, and no question about the location.
const isPublic = window.location.pathname.startsWith("/report/");

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {isPublic ? <CitizenPage /> : <BrowserRouter>
      <AuthProvider>
        <LocationProvider>
          <App />
        </LocationProvider>
      </AuthProvider>
    </BrowserRouter>}
  </React.StrictMode>
);
