import * as fleet from "../services/fleetService.js";
import * as handover from "../services/handoverService.js";
import * as checklists from "../services/checklistService.js";
import * as away from "../services/awayService.js";
import { closeMessage } from "../services/messageService.js";
import * as problems from "../services/problemService.js";
import { loadSampleFleet } from "../database/db.js";
import { assignWaitingBins } from "../services/assignmentService.js";
import { msToNextUpdate } from "../services/sensorService.js";
import { DEPOT } from "../config.js";

// For the handler
export const all = (req, res) => res.json(fleet.getFleet());
export const addTruck = (req, res) => res.status(201).json(fleet.addTruck(req.body ?? {}));
export const editTruck = (req, res) => res.json(fleet.editTruck(req.params.id, req.body ?? {}));
export const deleteTruck = (req, res) => res.json(fleet.deleteTruck(req.params.id));
export const addDriver = async (req, res) => res.status(201).json(await fleet.addDriver(req.body ?? {}));
export const editDriver = async (req, res) => res.json(await fleet.editDriver(req.params.id, req.body ?? {}));
export const deleteDriver = (req, res) => res.json(fleet.deleteDriver(req.params.id));
export const setDuty = (req, res) => res.json(away.setDutyOf(req.params.id, req.body?.isOnline, req.user.username));

// These answer with the new fleet, so the handler sees where the stops went.
const thenFleet = (change) => (req, res) => { change(req); away.noticeAway(); res.json(fleet.getFleet()); };
export const releaseStop = thenFleet((req) => fleet.releaseStop(req.params.binId));
export const releaseAllStops = thenFleet((req) => fleet.releaseAllStops(req.params.id));
export const previewHandover = (req, res) => res.json(handover.previewHandover(req.params.id, req.body ?? {}));
export const handOver = thenFleet((req) => handover.handOverNow(req.params.id, req.body ?? {}, req.user.username));
export const moveStop = thenFleet((req) => fleet.moveStop(req.params.binId, req.body?.driverId));
export const confirmUnloaded = thenFleet((req) => fleet.confirmUnloaded(req.params.id, req.user.username));
export const newShift = thenFleet((req) => fleet.startNewShift(req.params.id));
export const markChecked = thenFleet((req) => fleet.markChecked(req.params.number));

export const reset = (req, res) => {
  loadSampleFleet();
  assignWaitingBins();
  res.json({ message: "The sample fleet was restored." });
};

// For a driver. The driver always comes from the login, never from the request.
export const myRoute = (req, res) =>
  res.json({ ...fleet.getMyRoute(req.user.driverId), depot: DEPOT, msToNextUpdate: msToNextUpdate() });
export const setMyDuty = (req, res) => {
  const { isOnline, type, note } = req.body ?? {};
  res.json(away.setMyDuty(req.user.driverId, { isOnline, type, note, point: req.point }, req.user.username));
};
export const sendChecklist = (req, res) => res.status(201).json(checklists.saveChecklist(req.user.driverId, req.body ?? {}));
export const collect = (req, res) =>
  res.json(fleet.collectStop(req.user.driverId, req.params.binId, {
    point: req.point, confirmed: req.body?.confirmed, actionAt: req.actionAt, isLate: req.isLate,
  }));

export const reportProblem = (req, res) => {
  const { driverId } = req.user;
  if (req.isLate && fleet.tellTooLate("lateProblem", driverId, req.params.binId, req.actionAt)) return res.json({ tooLate: true });
  const { type, photo } = req.body ?? {};
  res.status(201).json(problems.reportProblem(driverId, req.params.binId, { type, photo, actionAt: req.actionAt }));
};
export const unload = (req, res) => res.json(fleet.unload(req.user.driverId, req.isLate ? undefined : req.point));
export const stopWork = (req, res) => {
  const { type, note } = req.body ?? {};
  res.status(201).json(away.cantContinue(req.user.driverId, { type, note, point: req.point, actionAt: req.actionAt, isLate: req.isLate }, req.user.username));
};
export const closeMyMessage = (req, res) => {
  closeMessage(req.user.driverId, req.params.number);
  res.json({ message: "The message was closed." });
};
export const undoCollect = (req, res) => res.json(fleet.undoCollect(req.user.driverId, req.params.binId));

export const saveMyPosition = (req, res) => {
  fleet.savePosition(req.user.driverId, req.cleanBody);
  res.json({ message: "The position was saved." });
};
