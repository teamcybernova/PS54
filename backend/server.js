import { PORT } from "./config.js";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`This project needs Node.js 22.13 or newer. You have ${process.versions.node}.`);
  console.error("Install the LTS version from https://nodejs.org and try again.");
  process.exit(1);
}

const { default: app } = await import("./app.js");

const { startSensors } = await import("./services/sensorService.js");
const { assignWaitingBins } = await import("./services/assignmentService.js");
const { hasHandler, removeOldLogins } = await import("./services/authService.js");
const { removeOldCounters } = await import("./services/limitService.js");
const { removeOldReadings } = await import("./services/readingService.js");
const { removeOldRoads } = await import("./services/roadService.js");
const { afterRestart } = await import("./services/handoverService.js");
const { removeOldPhotos } = await import("./services/photoService.js");
const { removeOldActions } = await import("./middleware/actions.js");
const { closeUnclearSms, removeOldSms } = await import("./services/smsService.js");
const { tick } = await import("./services/watchService.js");
const { removeOldLocations } = await import("./services/locationService.js");

const server = app.listen(PORT);
server.on("listening", () => {
  console.log(`Backend is running at http://localhost:${PORT}/api/bins`);
  if (!hasHandler()) console.log("Nobody can log in yet. Run this in the backend folder: npm run setup");
  afterRestart();
  closeUnclearSms();
  startSensors();
  assignWaitingBins();
  setInterval(tick, 5000); // checks stops that were marked as collected, and more
  const cleanUp = () => { removeOldLocations(); removeOldLogins(); removeOldCounters(); removeOldReadings(); removeOldRoads(); removeOldPhotos(); removeOldActions(); removeOldSms(); };
  cleanUp();
  setInterval(cleanUp, 3_600_000); // every hour
});
server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Is the backend already running in another terminal?`);
  } else {
    console.error(error);
  }
  process.exit(1);
});
