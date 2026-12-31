import { Router } from "express";
import * as sensor from "../controllers/sensorController.js";

// For devices, not for people: the key in the X-Device-Key header is the login.
const router = Router(); // every address here starts with /api/ingest

router.post("/readings", sensor.ingest);

export default router;
