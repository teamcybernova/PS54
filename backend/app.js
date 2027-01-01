import express from "express";
import cors from "cors";
import authRoutes from "./routes/authRoutes.js";
import binRoutes from "./routes/binRoutes.js";
import ingestRoutes from "./routes/ingestRoutes.js";
import fleetRoutes from "./routes/fleetRoutes.js";
import locationRoutes from "./routes/locationRoutes.js";
import myRoutes from "./routes/myRoutes.js";
import publicRoutes from "./routes/publicRoutes.js";
import reviewRoutes from "./routes/reviewRoutes.js";
import roadRoutes from "./routes/roadRoutes.js";
import systemRoutes from "./routes/systemRoutes.js";
import { addUser, checkOrigin } from "./middleware/auth.js";
import { notFound, errorHandler } from "./middleware/errorHandler.js";
import { ALLOWED_ORIGINS, PHOTO_BODY_LIMIT, TRUST_PROXY } from "./config.js";

const app = express();

// The website reaches this API through a proxy: Vite on the same computer, or Netlify and Render.
// Trust only those to say who the visitor really is.
app.set("trust proxy", TRUST_PROXY);
app.use(cors({ origin: ALLOWED_ORIGINS, credentials: true })); // no other website may read answers
app.use(checkOrigin);
app.use(["/api/my/stops/:binId/problem", "/api/public"], express.json({ limit: PHOTO_BODY_LIMIT })); // only here is a photo expected
app.use(express.json());

app.use(addUser);

// Each route file says which logins may use it.
app.use("/api/auth", authRoutes);
app.use("/api/public", publicRoutes);
app.use("/api/ingest", ingestRoutes);
app.use("/api/my", myRoutes);
app.use("/api/fleet", fleetRoutes);
app.use("/api/bins", binRoutes);
app.use("/api/locations", locationRoutes);
app.use("/api", reviewRoutes);
app.use("/api/roads", roadRoutes);
app.use("/api", systemRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
