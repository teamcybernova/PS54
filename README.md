# PS54: Dynamic Municipal Waste Collection

A website that shows how full each dustbin is, works out its priority, lists the bins that need collection, and suggests a short route to collect them.

This folder contains **Member 1 (frontend)**, **Member 2 (backend)** and **Member 3 (map and route)**.

> All fill levels are **simulated**. The places are real areas of Mumbai, but the bins are invented and the coordinates are approximate.

## 1. Start the project

You need **Node.js 22.13 or newer**. Check with `node -v`. If it is missing or older, install the LTS version from https://nodejs.org and reopen VS Code.

**Easy way (Windows):** double-click `start.bat`. The first run installs the packages, so it needs internet. Two black windows open (keep both open) and the website opens in your browser.

**Manual way:** open two terminals in VS Code.

Terminal 1, the backend:

```
cd backend
npm install
npm start
```

Terminal 2, the frontend:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. You only need `npm install` the first time. Press Ctrl+C in a terminal to stop it.

### How the two parts connect

The website calls addresses that start with `/api`. The file `frontend/vite.config.js` sends those calls to the backend at `http://localhost:5000`. You do not need to set anything up. If you change the backend port, change it there too.

## 2. Folder structure

```
PS54-WASTE-MANAGEMENT/
├── start.bat              starts everything on Windows
├── backend/
│   ├── server.js          starts the server
│   ├── app.js             connects the parts below
│   ├── config.js          SETTINGS: priority limits, port, depot
│   ├── routes/            which address runs which function
│   ├── controllers/       receives requests and sends answers
│   ├── services/          the real logic (priority is here)
│   ├── middleware/        checks input and handles errors
│   ├── database/          SQLite setup and the sample bins
│   └── tests/             automatic API tests
├── frontend/src/
│   ├── App.jsx            page list
│   ├── pages/             Dashboard, Dustbins, Details, Analytics, Map
│   ├── components/        reusable parts (RouteMap.jsx is the map)
│   ├── services/          calls to the backend, route planning (planRoute.js)
│   ├── fleet/             trucks, drivers and who collects what (dispatch.js)
│   └── styles.css         all the styling
└── docs/
    ├── API.md             every API address
    ├── HOW_IT_WORKS.md    how the route is worked out
    └── MEMBER3_GUIDE.md   the data the map and route use
```

The database is one file, `backend/database/waste.db`. It is created with 15 sample bins the first time the backend starts.

## 3. How priority works

| Fill level | Priority | Colour |
|---|---|---|
| 0 to 40% | Low | Teal |
| above 40 to 75% | Medium | Marigold |
| above 75 to 100% | High | Coral red |

The rule is one small function in `backend/services/priorityService.js`. Every change to a bin passes through `updateBin` in `binService.js`, which recalculates the priority and the time. The website only chooses the colour.

To change the limits, edit `PRIORITY_THRESHOLDS` in `backend/config.js` and restart the backend.

### Priority and status are different things

**Priority** says how full the bin is. **Status** says what is happening with its collection.

The status changes by itself when the fill level changes:

- At 76% or more it becomes **Collection Required**. This limit is `COLLECTION_REQUIRED_AT` in `config.js`.
- When a collected bin starts filling again, it goes back to **Pending**.

You can also choose any status yourself, or press **Mark as collected**, which sets the bin to 0% and saves the pickup.

Collection is also detected automatically. When a level falls by 20% or more and ends at 10% or lower, the bin becomes **Collected** and the pickup is saved in the history. Change these limits with `PICKUP_MIN_DROP` and `PICKUP_MAX_LEFT` in `config.js`.

### Simulated sensors

The backend acts as a sensor in every bin. Every 3 minutes each bin reports a level 0 to 25% higher, up to 100%, and a countdown on screen shows when. Nobody has to press anything. At the same moment a simulated truck empties up to 3 of the fullest waiting bins (`TRUCK_BINS_PER_UPDATE`), and the sensor detects it. Change `SENSOR_INTERVAL_MS` and `SENSOR_MAX_RISE` in `backend/config.js` to make it faster or slower.

### Map and route

The **Route map** page shows every bin and a suggested round trip from the depot through all bins marked **Collection Required**. Tick "Also collect Medium bins" to add those. The order comes from nearest neighbour, then 2-opt; see [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md). Lines and distances are straight-line, not by road. The background map comes from OpenStreetMap and needs internet; the markers and route work without it.

The **Fleet & Duty** page registers trucks and drivers and switches drivers Online or Offline. Every bin marked **Collection Required** goes to one online driver: the fullest bin is given out first, to the closest driver, and each stop a driver already has counts as 1.5 km extra so the work is shared. When a driver goes Offline, their unfinished stops move to the others, or wait in a queue if nobody is online. Choose a driver on the Dashboard or Route map to highlight their stops. Trucks, drivers and progress are saved only in this browser (`localStorage`, key `fleet`), so two devices do not share them. One driver at a time can follow the device's GPS.

### Login and languages

The website first asks for a name and a language (the 22 scheduled Indian languages and English). There is no password, so it does not protect anything. The choice is remembered in the browser; use **Change name or language** in the side menu.

The fonts (Inter, and Noto Sans for the other scripts) come from Google Fonts and need internet. Without it, the computer's own fonts are used.

The words are in `frontend/src/i18n/locales`, one file per language and one text per line, in the order listed in `i18n/index.js`. The translations were written by an AI and need checking by native speakers. The sample place names are translated too (`i18n/places.js`); places you add yourself show as typed.

### Your location (GPS)

The browser asks for your location as soon as the website opens. If you allow it, **Dustbins** sorts from where you are and the map shows a teal diamond. The collection route still starts at the depot. If you refuse, everything works from the depot.

The backend keeps only the latest position of each browser, under a random ID, and removes it after 24 hours without an update (`LOCATION_KEEP_HOURS` in `config.js`). No address lists everyone's location.

Browsers allow location only on `localhost` or an `https` address, so a phone that opens `http://<your laptop's IP>:5173` cannot share it. If you once chose "Never allow", click the icon beside the web address and allow location there.

## 4. Test every feature

Automatic tests: run `npm test` in the `backend` folder (API) and in the `frontend` folder (route and fleet). They use a temporary database, so your data is safe.

By hand:

1. **Dashboard:** check that the numbers load. Click a card to see only those bins.
2. **Sensors:** wait for the countdown to reach zero (3 minutes). Fill levels rise by themselves, and colours and numbers change.
3. **Automatic collection:** at the same update, up to 3 waiting bins drop to 0%, leaves the list and appears in the history on Analytics.
4. **Dustbins:** bins are listed High, Medium, Low, closest to the driver first. Change "Driver location", try search, and click "Fill level" to sort.
5. **Add dustbin:** enter 150 as the fill level. It is refused. Then enter 55, and it is saved as Medium.
6. **Edit:** change the location name. The fill level cannot be edited, because the sensor sets it.
7. **Delete:** remove that bin.
8. **View (eye icon):** watch the fill level and "Last updated" change.
9. **Analytics:** check that the charts match your changes.
10. **Route map:** numbered markers and a line show the route, and the side panel lists the same stops. Tick "Also collect Medium bins" and the route grows.
11. **Backend off:** stop the backend. A red message appears within 10 seconds. Start it and press "Try again".

"Reset sample data" in the side menu puts the first 15 bins back. Use it before a demo.

## 5. Problems and fixes

| Problem | Fix |
|---|---|
| `npm` or `node` is not recognised | Install Node.js, then close and reopen VS Code |
| "This project needs Node.js 22.13 or newer" | Install the LTS version from nodejs.org |
| "Cannot reach the backend" on the website | Run `npm start` in the `backend` folder and keep that terminal open |
| "Port 5000 is already in use" | The backend is already running in another terminal. Close that one |
| PowerShell says "running scripts is disabled" | Use a Command Prompt terminal, or type `npm.cmd` instead of `npm` |
| Port 5173 is busy | Vite picks another port. Use the address it prints |
| The data is a mess | Press "Reset sample data", or stop the backend, delete `backend/database/waste.db` and start again |

## 6. What is done and what is not

**Done:** dashboard, dustbin table (search, filter, sort, add, edit, delete, view), priority calculation, collection status, simulation, charts, collection history, map with route optimisation, error messages, phone and tablet layouts, API tests.

**Not done:**

- Routes that follow roads, truck capacity and traffic. The route uses straight lines.
- Real sensors. The fill levels are simulated.
- Login. Anyone who can open the website can change the data, so do not put it on the public internet like this.
