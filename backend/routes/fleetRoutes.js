import { Router } from "express";
import * as fleet from "../controllers/fleetController.js";
import { allow } from "../middleware/auth.js";

const router = Router(); // every address here starts with /api/fleet

router.use(allow("handler"));
router.get("/", fleet.all);
router.post("/reset", fleet.reset);
router.post("/trucks", fleet.addTruck);
router.put("/trucks/:id", fleet.editTruck);
router.delete("/trucks/:id", fleet.deleteTruck);
router.post("/trucks/:id/unloaded", fleet.confirmUnloaded);
router.post("/drivers/:id/new-shift", fleet.newShift);
router.post("/drivers", fleet.addDriver);
router.put("/drivers/:id", fleet.editDriver);
router.delete("/drivers/:id", fleet.deleteDriver);
router.put("/drivers/:id/duty", fleet.setDuty);
router.post("/drivers/:id/release", fleet.releaseAllStops);
router.post("/drivers/:id/handover/plan", fleet.previewHandover);
router.post("/drivers/:id/handover", fleet.handOver);
router.put("/stops/:binId", fleet.moveStop);
router.post("/stops/:binId/release", fleet.releaseStop);
router.post("/checks/:number", fleet.markChecked);

export default router;
