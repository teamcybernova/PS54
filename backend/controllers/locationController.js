import * as locations from "../services/locationService.js";

export const save = (req, res) => res.json(locations.saveLocation(req.params.deviceId, req.cleanBody));
export const getOne = (req, res) => res.json(locations.getLocation(req.params.deviceId));

export const remove = (req, res) => {
  locations.deleteLocation(req.params.deviceId);
  res.json({ message: "The location was deleted." });
};
