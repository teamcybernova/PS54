import { Router } from "express";
import * as review from "../controllers/reviewController.js";
import { allow } from "../middleware/auth.js";

const router = Router(); // every address here starts with /api
const handler = allow("handler");

router.get("/reviews", handler, review.all);
router.post("/reviews/:number", handler, review.decide);
router.post("/problems/:number", handler, review.decideProblem);
router.post("/citizen-reports/:number", handler, review.decideReport);
router.get("/checklists", handler, review.allChecklists);
router.post("/checklists/:number", handler, review.decideChecklist);
router.post("/problems/:number/reading", handler, review.answer("problem"));
router.post("/citizen-reports/:number/reading", handler, review.answer("report"));
router.post("/sensor-flags/:number", handler, review.decideReading);
router.get("/alerts/urgent", handler, review.urgent);
router.post("/alerts/:number/seen", handler, review.markSeen);
router.get("/photos/:number", handler, review.photo);

export default router;
