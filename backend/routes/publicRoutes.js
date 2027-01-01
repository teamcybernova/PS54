import { Router } from "express";
import { AppError } from "../middleware/errorHandler.js";
import { getBin } from "../services/binService.js";
import { reportBin, startReport, trackReport } from "../services/citizenService.js";
import { withinLimit } from "../services/limitService.js";

// Every address here starts with /api/public and works without a login, so it says as little as possible.
const router = Router();

router.get("/bins/:id", (req, res) => {
  if (!withinLimit(`public ${req.ip}`, 100, 15)) throw new AppError(429, "Too many requests. Please try again later.", undefined, "tooManyReports");
  const { id, location } = getBin(req.params.id);
  res.json({ id, location });
});

router.post("/bins/:id/token", (req, res) => res.status(201).json(startReport(req.ip, req.params.id)));
router.post("/bins/:id/reports", (req, res) => {
  res.status(201).json({ message: "Thank you. The report was sent.", ...reportBin(req.ip, req.params.id, req.body ?? {}) });
});
router.get("/tickets/:ticket", (req, res) => res.json(trackReport(req.ip, req.params.ticket)));

export default router;
