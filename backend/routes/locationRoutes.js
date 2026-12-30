import { Router } from "express";
import * as location from "../controllers/locationController.js";
import { validateDeviceId, validateLocation } from "../middleware/validate.js";

// Every address here starts with /api/locations.
// There is deliberately no address that lists everyone's location.
const router = Router();

router.put("/:deviceId", validateDeviceId, validateLocation, location.save);
router.get("/:deviceId", validateDeviceId, location.getOne);
router.delete("/:deviceId", validateDeviceId, location.remove);

export default router;
