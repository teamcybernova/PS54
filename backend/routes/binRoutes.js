import { Router } from "express";
import * as bin from "../controllers/binController.js";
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

export default router;
