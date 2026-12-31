// The fleet from the backend, and the driver whose route is highlighted.
import { createContext, useContext, useState } from "react";
import { useData } from "../services/DataContext.jsx";
import { waitingBins } from "./fleet.js";

const FleetContext = createContext(null);
export const useFleet = () => useContext(FleetContext);

export function FleetProvider({ children }) {
  const { bins, fleet, refresh } = useData();
  const [selectedId, setSelectedId] = useState(null);

  // Runs a change and reloads the data. Returns the error message, or "" if it worked.
  async function attempt(action) {
    try {
      await action();
      await refresh();
      return "";
    } catch (problem) {
      return problem.message;
    }
  }

  const value = {
    fleet,
    attempt,
    waiting: fleet ? waitingBins(fleet, bins) : [],
    selected: fleet?.drivers.find((driver) => driver.id === selectedId && driver.isOnline) ?? null,
    select: setSelectedId,
  };
  return <FleetContext.Provider value={value}>{children}</FleetContext.Provider>;
}
