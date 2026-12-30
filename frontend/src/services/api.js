// Every call to the backend is in this file.
import { t } from "../i18n/index.js";

async function request(path, method = "GET", body) {
  let response;
  try {
    response = await fetch("/api" + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(t("offline"));
  }

  const data = await response.json().catch(() => null);
  if (!data) throw new Error(t("offline")); // Vite answers without JSON when the backend is off
  if (!response.ok) {
    const error = new Error(data.error);
    error.fields = data.fields; // messages for individual form fields
    throw error;
  }
  return data;
}

export const getBins = () => request("/bins");
export const getStats = () => request("/dashboard/stats");
export const getSettings = () => request("/settings");
export const getCollections = () => request("/collections");

export const addBin = (bin) => request("/bins", "POST", bin);
export const editBin = (id, changes) => request(`/bins/${id}`, "PUT", changes);
export const deleteBin = (id) => request(`/bins/${id}`, "DELETE");
export const setFill = (id, fillPercentage) => request(`/bins/${id}/fill`, "PATCH", { fillPercentage });
export const setStatus = (id, status) =>
  request(`/bins/${id}/status`, "PATCH", { status, emptyBin: status === "Collected" });

export const saveLocation = (deviceId, place) => request(`/locations/${deviceId}`, "PUT", place);
export const deleteLocation = (deviceId) => request(`/locations/${deviceId}`, "DELETE");

export const simulate = () => request("/simulate", "POST");
export const resetData = () => request("/reset", "POST");
