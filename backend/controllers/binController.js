// Controllers connect a web request to the right service function.
import * as bins from "../services/binService.js";

export const list = (req, res) => res.json(bins.getAllBins(req.query));
export const getOne = (req, res) => res.json(bins.getBin(req.params.id));
export const create = (req, res) => res.status(201).json(bins.createBin(req.cleanBody));
export const update = (req, res) => res.json(bins.updateBin(req.params.id, req.cleanBody));

export const remove = (req, res) => {
  const bin = bins.deleteBin(req.params.id);
  res.json({ message: `Dustbin ${bin.id} was deleted.` });
};

// Marking a bin as collected with emptyBin: true also sets its fill to 0%.
export const updateStatus = (req, res) => {
  const changes = { status: req.cleanBody.status };
  if (changes.status === "Collected" && req.body.emptyBin === true) changes.fillPercentage = 0;
  res.json(bins.updateBin(req.params.id, changes));
};
