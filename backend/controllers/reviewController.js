// Everything that waits for a decision by the handler.
import * as alerts from "../services/alertService.js";
import { getPhoto } from "../services/photoService.js";
import { answerReading, decideFlag } from "../services/sensorCheckService.js";
import { getFlags } from "../services/flagService.js";
import { noticeAway } from "../services/awayService.js";
import * as checklists from "../services/checklistService.js";
import * as citizens from "../services/citizenService.js";
import * as problems from "../services/problemService.js";
import * as verifications from "../services/verificationService.js";

const everything = () => ({ ...verifications.getReviews(), problems: problems.getProblems(), alerts: alerts.getAlerts(), reports: citizens.getReports(), flags: getFlags(), checklists: checklists.getWaitingChecks() });
export const all = (req, res) => res.json(everything());

export const decide = (req, res) => {
  verifications.decide(req.params.number, req.body?.approve, req.body?.reason, req.user.username);
  noticeAway();
  res.json(everything());
};
export const decideProblem = (req, res) => {
  problems.decideProblem(req.params.number, req.body?.decision, req.user.username);
  noticeAway();
  res.json(everything());
};
export const decideReport = (req, res) => {
  citizens.decideReport(req.params.number, req.body?.decision, req.user.username);
  res.json(everything());
};
export const decideChecklist = (req, res) => {
  checklists.decideChecklist(req.params.number, req.body?.approve, req.body?.reason, req.user.username);
  res.json(everything());
};
export const allChecklists = (req, res) => res.json(checklists.getChecks());
export const decideReading = (req, res) => {
  decideFlag(req.params.number, req.body?.decision, req.user.username);
  noticeAway();
  res.json(everything());
};
// source: "report" (citizen) or "problem" (driver)
export const answer = (source) => (req, res) => {
  answerReading(source, req.params.number, req.body?.isRight, req.user.username);
  noticeAway();
  res.json(everything());
};
export const urgent = (req, res) => res.json({ ...alerts.urgentAlerts(), checklists: checklists.getWaitingChecks().map((check) => check.number) });
export const markSeen = (req, res) => {
  alerts.markSeen(req.params.number);
  res.json(everything());
};

export const photo = (req, res) => {
  const { type, data } = getPhoto(req.params.number);
  res.set({
    "Content-Type": type, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'", "Cache-Control": "private, max-age=3600",
  });
  res.end(data);
};
