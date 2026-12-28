// The order in which a driver should visit the bins.

// Straight-line distance in km between two { latitude, longitude } points.
export function distanceKm(a, b) {
  const rad = (degrees) => (degrees * Math.PI) / 180;
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const RANK = { High: 0, Medium: 1, Low: 2 };

// High first, then Medium, then Low. Inside each priority, the bin closest
// to the driver comes first. Each bin also gets its distance.
export function sortForDriver(bins, driver) {
  return bins
    .map((bin) => ({ ...bin, distance: distanceKm(driver, bin) }))
    .sort((a, b) => RANK[a.priority] - RANK[b.priority] || a.distance - b.distance);
}
