// Real sensors: connecting them (handler) and receiving their readings (device).
import * as devices from "../services/deviceService.js";
import { getBin } from "../services/binService.js";
import { getReadings } from "../services/readingService.js";

export const readings = (req, res) => res.json(getReadings(getBin(req.params.id).id));
export const save = (req, res) => res.json(devices.saveDevice(req.params.id, req.body ?? {}));
export const newKey = (req, res) => res.json(devices.changeKey(req.params.id));

export const remove = (req, res) => {
  devices.removeDevice(req.params.id);
  res.json({ message: "The sensor was removed. This dustbin is simulated again." });
};

export const ingest = (req, res) => res.json(devices.saveMeasurement(req.get("X-Device-Key"), req.body?.distanceCm, req.ip));
