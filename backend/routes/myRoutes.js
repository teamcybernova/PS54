import { Router } from "express";
import * as fleet from "../controllers/fleetController.js";
import { allow } from "../middleware/auth.js";
import { readAction } from "../middleware/actions.js";
import { heartbeat } from "../services/awayService.js";
import { readPoint, validateLocation } from "../middleware/validate.js";

// Every address here starts with /api/my. A driver can only ever reach their own data.
const router = Router();

router.use(allow("driver"));
router.use((req, res, next) => { heartbeat(req.user.driverId); next(); });
router.get("/route", fleet.myRoute);
router.put("/duty", readPoint, fleet.setMyDuty);
router.post("/checklist", fleet.sendChecklist);
router.put("/position", validateLocation, fleet.saveMyPosition);
router.post("/messages/:number/seen", fleet.closeMyMessage);
router.post("/cant-continue", readPoint, readAction, fleet.stopWork);
router.post("/unload", readPoint, readAction, fleet.unload);
router.post("/stops/:binId/problem", readAction, fleet.reportProblem);
router.post("/stops/:binId/collect", readPoint, readAction, fleet.collect);
router.post("/stops/:binId/undo", fleet.undoCollect);

export default router;
