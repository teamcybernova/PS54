import { Router } from "express";
import * as review from "../controllers/reviewController.js";
import { allow } from "../middleware/auth.js";

const router = Router(); // every address here starts with /api/reviews

router.use(allow("handler"));
router.get("/", review.all);
router.post("/:number", review.decide);

export default router;
