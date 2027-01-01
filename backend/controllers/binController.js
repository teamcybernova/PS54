// Controllers connect a web request to the right service function.
import * as bins from "../services/binService.js";
import { simulateEmptying } from "../services/verificationService.js";
import { describePrediction, getSpeeds, speedOf } from "../services/predictionService.js";
import { withOverdue } from "../services/overdueService.js";
import { flagsByBin } from "../services/flagService.js";
import { endHold } from "../services/problemService.js";
import { describeSensor } from "../services/deviceService.js";

// What the website shows about a dustbin besides its own record.
const describe = (bin, speeds = { [bin.id]: speedOf(bin.id) }, flags = flagsByBin()) =>
  ({ ...withOverdue(bin), sensor: describeSensor(bin.id), ...describePrediction(bin, speeds), flags: flags[bin.id] ?? [] });

export const list = (req, res) => {
  const [speeds, flags] = [getSpeeds(), flagsByBin()];
  res.json(bins.getAllBins(req.query).map((bin) => describe(bin, speeds, flags)));
};
export const getOne = (req, res) => res.json(describe(bins.getBin(req.params.id)));
export const create = (req, res) => res.status(201).json(describe(bins.createBin(req.cleanBody)));
export const update = (req, res) => res.json(describe(bins.updateBin(req.params.id, req.cleanBody)));

export const simulateEmpty = (req, res) => res.json(describe(simulateEmptying(req.params.id, req.body?.level)));

export const removeHold = (req, res) => {
  endHold(req.params.id);
  res.json(describe(bins.getBin(req.params.id)));
};

export const remove = (req, res) => {
  const bin = bins.deleteBin(req.params.id);
  res.json({ message: `Dustbin ${bin.id} was deleted.` });
};

export const updateStatus = (req, res) => res.json(describe(bins.updateBin(req.params.id, { status: req.cleanBody.status })));
