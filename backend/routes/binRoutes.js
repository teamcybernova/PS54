import { Router } from "express";
import * as bin from "../controllers/binController.js";
import * as sensor from "../controllers/sensorController.js";
import { allow } from "../middleware/auth.js";
import {
  validateNewBin, validateBinChanges, validateFill, validateStatus, validateFilters,
} from "../middleware/validate.js";

const router = Router(); // every address here starts with /api/bins

router.use(allow("handler"));
router.get("/", validateFilters, bin.list);
router.get("/:id", bin.getOne);
router.post("/", validateNewBin, bin.create);
router.put("/:id", validateBinChanges, bin.update);
router.delete("/:id", bin.remove);

router.patch("/:id/fill", validateFill, bin.update);
router.patch("/:id/status", validateStatus, bin.updateStatus);

router.post("/:id/end-hold", bin.removeHold);
router.post("/:id/simulate-empty", bin.simulateEmpty);
router.get("/:id/readings", sensor.readings);
router.put("/:id/sensor", sensor.save);
router.post("/:id/sensor/key", sensor.newKey);
router.delete("/:id/sensor", sensor.remove);

export default router;
