import express from "express";
import cors from "cors";
import binRoutes from "./routes/binRoutes.js";
import locationRoutes from "./routes/locationRoutes.js";
import systemRoutes from "./routes/systemRoutes.js";
import { notFound, errorHandler } from "./middleware/errorHandler.js";

const app = express();

app.use(cors()); // lets Member 3's code call this API from another address
app.use(express.json());

app.use("/api/bins", binRoutes);
app.use("/api/locations", locationRoutes);
app.use("/api", systemRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
