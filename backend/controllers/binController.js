// Controllers connect a web request to the right service function.
import * as bins from "../services/binService.js";
import { simulateEmptying } from "../services/verificationService.js";
import { describePrediction, getSpeeds } from "../services/predictionService.js";
import { withOverdue } from "../services/overdueService.js";
import { endHold } from "../services/problemService.js";
import { describeSensor } from "../services/deviceService.js";

// What the website shows about a dustbin besides its own record.
const describe = (bin, speeds) => ({ ...withOverdue(bin), sensor: describeSensor(bin.id), ...describePrediction(bin, speeds ?? getSpeeds()) });

export const list = (req, res) => {
  const speeds = getSpeeds();
  res.json(bins.getAllBins(req.query).map((bin) => describe(bin, speeds)));
};
export const getOne = (req, res) => res.json(describe(bins.getBin(req.params.id)));
export const create = (req, res) => res.status(201).json(describe(bins.createBin(req.cleanBody)));
export const update = (req, res) => res.json(describe(bins.updateBin(req.params.id, req.cleanBody, { actor: req.user.username })));

export const simulateEmpty = (req, res) => res.json(describe(simulateEmptying(req.params.id, req.body?.level)));

export const removeHold = (req, res) => {
  endHold(req.params.id);
  res.json(describe(bins.getBin(req.params.id)));
};

export const remove = (req, res) => {
  const bin = bins.deleteBin(req.params.id);
  res.json({ message: `Dustbin ${bin.id} was deleted.` });
};

// Marking a bin as collected with emptyBin: true also sets its fill to 0%.
export const updateStatus = (req, res) => {
  const changes = { status: req.cleanBody.status };
  // A real sensor reports by itself that the bin is empty.
  if (changes.status === "Collected" && req.body.emptyBin === true && !bins.isReal(req.params.id.toUpperCase())) changes.fillPercentage = 0;
  res.json(describe(bins.updateBin(req.params.id, changes, { actor: req.user.username })));
};
