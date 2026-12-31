import { Router } from "express";
import * as auth from "../controllers/authController.js";

const router = Router(); // every address here starts with /api/auth and works without a login

router.post("/login", auth.login);
router.post("/logout", auth.logout);
router.get("/me", auth.me);

export default router;
