// Registers trucks and drivers, gives a truck to a driver, and edits both.
import { useState } from "react";
import Dialog from "../components/Dialog.jsx";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { useFleet } from "./FleetContext.jsx";
import { driverOfTruck, routeOf } from "./fleet.js";
import { t, tp } from "../i18n/index.js";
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

// The values of a form, its error message, and saving.
function useForm(start, save, onSaved) {
  const { attempt } = useFleet();
  const [values, setValues] = useState(start);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    const problem = await attempt(() => save(values));
    setBusy(false);
    setError(problem);
    if (!problem) onSaved(values, setValues);
  }
  const bind = (name) => ({
    value: values[name],
    onChange: (event) => { setValues({ ...values, [name]: event.target.value }); setError(""); },
  });
  return { values, setValues, bind, submit, busy, error: error && <p className="field-error" role="alert">{error}</p> };
}

// One form: shows the error, or a message and empty boxes after saving.
function FleetForm({ title, action, empty, save, message, children }) {
  const { setToast } = useData();
  const form = useForm(empty, save, (values, setValues) => {
    setToast({ text: message(values) });
    setValues(empty);
  });
  return (
    <form className="panel" onSubmit={form.submit} noValidate>
      <h2>{title}</h2>
      {children(form.bind, form.values, form.setValues)}
      {form.error}
      <button className="button primary" disabled={form.busy}>{action}</button>
    </form>
  );
}

// The username and password of a driver.
function LoginFields({ bind, hint }) {
  return (
    <>
      <label className="field">{t("username")}<input maxLength={30} autoComplete="off" autoCapitalize="none" spellCheck={false} dir="ltr" {...bind("username")} /></label>
      <label className="field">
        {t("password")}
        <input type="password" maxLength={128} autoComplete="new-password" dir="ltr" {...bind("password")} />
        {hint && <small className="cell-note">{hint}</small>}
      </label>
    </>
  );
}

// loginOnly: just the username and password, for a driver who has no login yet.
export function EditDriver({ driver, loginOnly, onClose }) {
  const { setToast } = useData();
  const form = useForm(
    { name: driver.name, truckId: driver.assignedTruckId ?? "", username: driver.username ?? "", password: "" },
    // Only what was changed: an unchanged username must not look like a new login.
    ({ name, truckId, username, password }) => {
      if (loginOnly && !(username.trim() && password)) throw new Error(t("enterLogin"));
      return api.editDriver(driver.id, {
        ...(!loginOnly && { name, truckId: truckId || null }), password: password || undefined,
        username: username.trim() === (driver.username ?? "") ? undefined : username.trim(),
      });
    },
    ({ name }) => { setToast({ text: t("savedToast", { id: name.trim() }) }); onClose(); }
  );
  return (
    <Dialog title={`${t(loginOnly ? "createLogin" : "edit")}: ${driver.name}`} onClose={onClose}>
      <form onSubmit={form.submit} noValidate>
        {!loginOnly && (
          <>
            <label className="field">{ft("name")}<input maxLength={40} {...form.bind("name")} /></label>
            <label className="field">
              {ft("truck")}
              <select {...form.bind("truckId")}><option value="">{ft("noTruck")}</option><TruckOptions driverId={driver.id} /></select>
            </label>
          </>
        )}
        <LoginFields bind={form.bind} hint={driver.username && t("passwordHint")} />
        {form.error}
        <DialogButtons busy={form.busy} onClose={onClose} />
      </form>
    </Dialog>
  );
}

export function EditTruck({ truck, onClose }) {
  const { setToast } = useData();
  const form = useForm(
    { plate: truck.plate },
    ({ plate }) => api.editTruck(truck.id, { plate }),
    ({ plate }) => { setToast({ text: t("savedToast", { id: plate.trim().toUpperCase() }) }); onClose(); }
  );
  return (
    <Dialog title={`${t("edit")}: ${truck.plate}`} onClose={onClose}>
      <form onSubmit={form.submit} noValidate>
        <label className="field">{ft("plate")}<input maxLength={20} {...form.bind("plate")} /></label>
        {form.error}
        <DialogButtons busy={form.busy} onClose={onClose} />
      </form>
    </Dialog>
  );
}

// Moves one dustbin to another driver who is on duty. A dustbin that has a driver can also be released.
export function MoveStop({ binId, onClose }) {
  const { setToast } = useData();
  const { fleet } = useFleet();
  const owner = fleet.drivers.find((driver) => routeOf(fleet, driver.id).stops.includes(binId));
  const others = fleet.drivers.filter((driver) => driver.isOnline && driver.id !== owner?.id);
  const form = useForm(
    { driverId: owner ? "" : others[0]?.id ?? "" },
    ({ driverId }) => (driverId ? api.moveStop(binId, driverId) : api.releaseStop(binId)),
    () => { setToast({ text: t("savedToast", { id: binId }) }); onClose(); }
  );
  const title = t("moveStop", { id: binId });
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={form.submit} noValidate>
        <select aria-label={title} {...form.bind("driverId")}>
          {owner && <option value="">{t("anyDriver")}</option>}
          {others.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
        </select>
        {owner && !form.values.driverId && <p>{t("releaseOneText", { id: binId, name: owner.name })}</p>}
        {form.error}
        <DialogButtons busy={form.busy} onClose={onClose} />
      </form>
    </Dialog>
  );
}

function DialogButtons({ busy, onClose }) {
  return (
    <div className="dialog-buttons">
      <button type="button" className="button" onClick={onClose}>{t("cancel")}</button>
      <button className="button primary" disabled={busy}>{t("save")}</button>
    </div>
  );
}

export default function FleetForms() {
  const { bins } = useData();
  const { fleet } = useFleet();
  const places = [...new Map(bins.map((bin) => [bin.location, bin])).values()];

  return (
    <div className="fleet-forms">
      <FleetForm
        title={ft("addTruck")} action={ft("saveTruck")} empty={{ plate: "" }}
        save={api.addTruck} message={() => ft("truckAdded")}
      >
        {(bind) => <label className="field">{ft("plate")}<input maxLength={20} placeholder="MH-01-AB-1234" {...bind("plate")} /></label>}
      </FleetForm>

      <FleetForm
        title={ft("addDriver")} action={ft("saveDriver")} empty={{ name: "", placeId: "", truckId: "", username: "", password: "" }}
        save={api.addDriver} message={({ name }) => ft("driverAdded", { name: name.trim() })}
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
            <LoginFields bind={bind} />
          </>
        )}
      </FleetForm>

      <FleetForm
        title={ft("assign")} action={ft("saveAssign")} empty={{ driverId: "", truckId: "" }}
        save={({ driverId, truckId }) => {
          if (!driverId) throw new Error(ft("needsDriver"));
          return api.editDriver(driverId, { truckId: truckId || null });
        }}
        message={() => ft("assigned")}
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
