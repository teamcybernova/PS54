import { Router } from "express";
import { allow } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { validatePoints } from "../middleware/validate.js";
import { getRoute } from "../services/roadService.js";
import { withinLimit } from "../services/limitService.js";

const router = Router(); // every address here starts with /api/roads

router.post("/", allow("handler", "driver"), validatePoints, async (req, res) => {
  if (!withinLimit(`roads ${req.user.username}`, 120, 5)) throw new AppError(429, "Too many routes. Try again in 5 minutes.");
  res.json(await getRoute(req.points));
});

export default router;
