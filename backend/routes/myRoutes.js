import { Router } from "express";
import * as fleet from "../controllers/fleetController.js";
import { allow } from "../middleware/auth.js";
import { readPoint, validateLocation } from "../middleware/validate.js";

// Every address here starts with /api/my. A driver can only ever reach their own data.
const router = Router();

router.use(allow("driver"));
router.get("/route", fleet.myRoute);
router.put("/duty", readPoint, fleet.setMyDuty);
router.put("/position", validateLocation, fleet.saveMyPosition);
router.post("/unload", readPoint, fleet.unload);
router.post("/stops/:binId/collect", readPoint, fleet.collect);
router.post("/stops/:binId/undo", fleet.undoCollect);

export default router;
