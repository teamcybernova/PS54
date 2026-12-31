// Everything that waits for a decision by the handler.
import * as verifications from "../services/verificationService.js";

export const all = (req, res) => res.json(verifications.getReviews());

export const decide = (req, res) => {
  verifications.decide(req.params.number, req.body?.approve, req.user.username);
  res.json(verifications.getReviews());
};
