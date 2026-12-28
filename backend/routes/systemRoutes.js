import { Router } from "express";
import * as system from "../controllers/systemController.js";

const router = Router(); // every address here starts with /api

router.get("/health", system.health);
router.get("/settings", system.settings);
router.get("/dashboard/stats", system.stats);
router.get("/collections", system.collections);
router.post("/simulate", system.simulate);
router.post("/reset", system.reset);

export default router;
