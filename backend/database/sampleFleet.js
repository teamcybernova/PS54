// SIMULATED DATA: invented drivers and number plates.
// Everyone starts Offline. A driver who is Online gets dustbins that stay locked to
// them, so only somebody who can really log in and collect should be Online.
// Order: id, number plate, type, volume in litres
export const sampleTrucks = [
  ["T1", "MH-01-DEMO-1", "mini", 2000], ["T2", "MH-01-DEMO-2", "mini", 2000],
  ["T3", "MH-01-DEMO-3", "mini", 2000], ["T4", "MH-01-DEMO-4", "mini", 2000],
];

// Order: id, name, truck, the sample dustbin where the driver starts
export const sampleDrivers = [
  ["D1", "Asha Patil", "T1", "B013"],
  ["D2", "Ravi Shinde", "T2", "B014"],
  ["D3", "Imran Shaikh", "T3", "B011"],
  ["D4", "Neha More", null, "B001"],
];
