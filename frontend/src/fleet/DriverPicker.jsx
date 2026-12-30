// Chooses whose route is highlighted. Used on the Dashboard and the Route map.
import { Link } from "react-router-dom";
import { useFleet } from "./FleetContext.jsx";
import { routeOf } from "./dispatch.js";
import { ft } from "./text.js";

export default function DriverPicker() {
  const { fleet, selected, select, waiting } = useFleet();
  const online = fleet.drivers.filter((driver) => driver.isOnline);
  return (
    <section className="panel driver-picker" aria-label={ft("routesOf")}>
      <div className="panel-header">
        <h2>{ft("routesOf")}</h2>
        <Link to="/fleet">{ft("fleet")}</Link>
      </div>
      {online.length === 0 ? <p>{ft("nobodyShort", { n: waiting.length })}</p> : (
        <div className="button-row">
          <button className="button" aria-pressed={!selected} onClick={() => select(null)}>{ft("all")}</button>
          {online.map((driver) => {
            const { stops, done } = routeOf(fleet, driver.id);
            return (
              <button key={driver.id} className="button" aria-pressed={selected?.id === driver.id} onClick={() => select(driver.id)}>
                {driver.name} <span className="number">{done.length}/{done.length + stops.length}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
