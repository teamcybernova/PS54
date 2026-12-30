// Registers trucks and drivers, and gives a truck to a driver.
import { useState } from "react";
import { useData } from "../services/DataContext.jsx";
import { useFleet } from "./FleetContext.jsx";
import { driverOfTruck } from "./dispatch.js";
import { tp } from "../i18n/index.js";
import { ft } from "./text.js";

// The trucks for a drop-down. A truck that another driver has cannot be chosen.
function TruckOptions({ driverId }) {
  const { fleet } = useFleet();
  return fleet.trucks.map((truck) => {
    const holder = driverOfTruck(fleet, truck.id);
    const taken = Boolean(holder) && holder.id !== driverId;
    return (
      <option key={truck.id} value={truck.id} disabled={taken}>
        {holder ? ft("truckTaken", { plate: truck.plate, name: holder.name }) : truck.plate}
      </option>
    );
  });
}

// One form: shows the error, or a message and empty boxes after saving.
function FleetForm({ title, action, empty, save, message, children }) {
  const { setToast } = useData();
  const [values, setValues] = useState(empty);
  const [error, setError] = useState("");

  function submit(event) {
    event.preventDefault();
    const problem = save(values);
    setError(problem ?? "");
    if (problem) return;
    setToast({ text: message(values) });
    setValues(empty);
  }
  const bind = (name) => ({
    value: values[name],
    onChange: (event) => { setValues({ ...values, [name]: event.target.value }); setError(""); },
  });

  return (
    <form className="panel" onSubmit={submit} noValidate>
      <h2>{title}</h2>
      {children(bind, values, setValues)}
      {error && <p className="field-error" role="alert">{ft(error)}</p>}
      <button className="button primary">{action}</button>
    </form>
  );
}

export default function FleetForms() {
  const { bins } = useData();
  const { fleet, addTruck, addDriver, assignTruck } = useFleet();
  const places = [...new Map(bins.map((bin) => [bin.location, bin])).values()];

  return (
    <div className="fleet-forms">
      <FleetForm
        title={ft("addTruck")} action={ft("saveTruck")} empty={{ plate: "" }}
        save={({ plate }) => addTruck(plate)} message={() => ft("truckAdded")}
      >
        {(bind) => <label className="field">{ft("plate")}<input maxLength={20} placeholder="MH-01-AB-1234" {...bind("plate")} /></label>}
      </FleetForm>

      <FleetForm
        title={ft("addDriver")} action={ft("saveDriver")} empty={{ name: "", placeId: "", truckId: "" }}
        save={({ name, placeId, truckId }) => addDriver({ name, place: bins.find((bin) => bin.id === placeId), truckId: truckId || null })}
        message={({ name }) => ft("driverAdded", { name: name.trim() })}
      >
        {(bind) => (
          <>
            <label className="field">{ft("name")}<input maxLength={40} {...bind("name")} /></label>
            <label className="field">
              {ft("startArea")}
              <select {...bind("placeId")}>
                <option value="">{ft("choose")}</option>
                {places.map((bin) => <option key={bin.id} value={bin.id}>{tp(bin.location)}</option>)}
              </select>
            </label>
            <label className="field">
              {ft("truck")}
              <select {...bind("truckId")}><option value="">{ft("noTruck")}</option><TruckOptions /></select>
            </label>
          </>
        )}
      </FleetForm>

      <FleetForm
        title={ft("assign")} action={ft("saveAssign")} empty={{ driverId: "", truckId: "" }}
        save={({ driverId, truckId }) => assignTruck(driverId, truckId || null)} message={() => ft("assigned")}
      >
        {(bind, values, setValues) => (
          <>
            <label className="field">
              {ft("driver")}
              <select
                {...bind("driverId")}
                onChange={(event) => {
                  const driver = fleet.drivers.find((item) => item.id === event.target.value);
                  setValues({ driverId: event.target.value, truckId: driver?.assignedTruckId ?? "" });
                }}
              >
                <option value="">{ft("choose")}</option>
                {fleet.drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
              </select>
            </label>
            <label className="field">
              {ft("truck")}
              <select {...bind("truckId")}><option value="">{ft("noTruck")}</option><TruckOptions driverId={values.driverId} /></select>
            </label>
          </>
        )}
      </FleetForm>
    </div>
  );
}
