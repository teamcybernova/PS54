import { Router } from "express";
import * as system from "../controllers/systemController.js";
import * as report from "../controllers/reportController.js";
import { allow } from "../middleware/auth.js";

const router = Router(); // every address here starts with /api

router.get("/health", system.health); // the only one here that works without a login

router.use(allow("handler"));
router.get("/settings", system.settings);
router.put("/settings", system.changeSettings);
router.get("/dashboard/stats", system.stats);
router.get("/reports", report.reports);
router.get("/impact", report.impact);
router.get("/hotspots", report.hotspots);
router.get("/unloads", report.unloads);
router.get("/demo", report.demo);
router.get("/sms", report.sms);
router.get("/collections", system.collections);
router.post("/simulate", system.simulate);
router.post("/reset", system.reset);

export default router;
