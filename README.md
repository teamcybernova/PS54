# PS54: Dynamic Municipal Waste Collection

A website that shows how full each dustbin is, works out its priority, lists the bins that need collection, and suggests a short route to collect them.

This folder contains **Member 1 (frontend)**, **Member 2 (backend)** and **Member 3 (map and route)**.

> Fill levels are **simulated**, except for a dustbin that you connect to a real ESP32 sensor ([docs/SENSOR_SETUP.md](docs/SENSOR_SETUP.md)). The places are real areas of Mumbai, but the bins are invented and the coordinates are approximate.

## 1. Start the project

You need **Node.js 22.13 or newer**. Check with `node -v`. If it is missing or older, install the LTS version from https://nodejs.org and reopen VS Code.

**Easy way (Windows):** double-click `start.bat`. The first run installs the packages, so it needs internet, and asks you to choose the handler's username and password. Two black windows open (keep both open) and the website opens in your browser.

**Manual way:** open two terminals in VS Code.

Terminal 1, the backend:

```
cd backend
npm install
npm run setup
npm start
```

Terminal 2, the frontend:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. You only need `npm install` and `npm run setup` the first time. Press Ctrl+C in a terminal to stop it.

### Log in

| Role | How to get a login | What they can do |
|---|---|---|
| **Handler** (admin) | `npm run setup` in the `backend` folder asks for a username and password | All pages. Add, edit and delete dustbins, trucks and drivers; release or move stops; settings, simulate and reset |
| **Driver** | The handler creates it on **Fleet & Duty**: press **Create login** beside a driver, or fill in username and password when registering a new one | One screen, made for a phone: duty switch, own stops, own map, **Mark as collected** |

Choose **Driver** or **Handler** on the login page first. No password is stored in the code, and nobody can read a password back. If the handler forgets theirs, run `npm run setup` again with the same username and choose a new one. If a driver forgets theirs, the handler types a new one under **Manage > Edit**.

After 5 wrong passwords for one username, that computer or phone must wait 15 minutes. A login lasts 12 hours. The settings are at the top of `backend/config.js`.

### Optional: keys and services

Everything works without this. Copy `backend/.env.example` to `backend/.env`, fill in what you need and restart the backend. `.env` is in `.gitignore`: never put it on GitHub.

| Setting | What it is for | Without it |
|---|---|---|
| `OSRM_URL` | Your own road server | The public OSRM demo server, which is for light use only. Empty: straight lines |
| `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | Real SMS. Needs a Twilio account, costs money, and Indian numbers can need a sender registration (DLT) | Test mode: messages are only written down, nothing is sent |

### How the two parts connect

The website calls addresses that start with `/api`. The file `frontend/vite.config.js` sends those calls to the backend at `http://localhost:5000`. You do not need to set anything up. If you change the backend port, change it there too.

### Put it on the internet: Render and Netlify

The backend runs on Render (`render.yaml`), the website on Netlify (`netlify.toml`). Visitors only see the Netlify address: Netlify passes `/api` on to Render, so the login cookie works as on your own computer.

1. **Render:** choose **New > Blueprint** and this repository. Fill in `HANDLER_USERNAME` and `HANDLER_PASSWORD` (the first login, 8 characters or more) and `ALLOWED_ORIGINS` (the Netlify address, for example `https://my-site.netlify.app`; you can correct it after step 2). Copy the address that Render gives you.
2. **Netlify:** choose **Add new project > Import an existing project** and this repository. The Render address is in `netlify.toml` (`BACKEND_URL` and the first redirect). If yours is different, change it in both places, then deploy.
3. Check that `ALLOWED_ORIGINS` on Render is exactly the Netlify address, without a `/` at the end. Otherwise every login answers "This website may not use the API."
4. Log in, and enter the Netlify address on **Settings** for the QR codes.

**The free plan of Render deletes the database** at every deploy and restart, and when nobody has used the site for 15 minutes. It then starts again with the sample data and the handler login; driver logins, settings and reports are gone. The next visitor waits about a minute. To keep the data, choose a paid plan and turn on the `disk` and `DB_FILE` lines in `render.yaml`.

A real ESP32 sensor needs the `https` address of Render as `SERVER_URL` and a `ROOT_CA`; see [docs/SENSOR_SETUP.md](docs/SENSOR_SETUP.md).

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
│   │   ├── dispatch.js            which driver gets which bin
│   │   └── assignmentService.js   locks a bin to its driver
│   ├── middleware/        checks logins, roles and input, handles errors
│   ├── database/          SQLite setup, sample bins and sample fleet
│   ├── scripts/           creates the handler login
│   ├── .env.example       copy to .env for keys
│   └── tests/             automatic API tests
├── esp32/                 the program for the real sensor
├── frontend/src/
│   ├── App.jsx            page list
│   ├── pages/             Login, Dashboard, Dustbins, Details, Analytics, Map, To decide, Reports, Impact, Demo, QR codes, Settings, Driver, Citizen
│   ├── components/        reusable parts (RouteMap.jsx is the map)
│   ├── services/          calls to the backend, route planning (planRoute.js)
│   ├── fleet/             the Fleet & Duty page
│   └── styles.css         all the styling
├── simulator/             a simulated working day with bots (see its README)
└── docs/
    ├── API.md             every API address
    ├── HOW_IT_WORKS.md    how the route is worked out
    ├── SENSOR_SETUP.md    wiring and setup of the real sensor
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

- When a sensor says 76% or more for 2 minutes, it becomes **Collection Required**. The time is on the **Settings** page, the 76% is `COLLECTION_REQUIRED_AT` in `config.js`. A level from **Add waste now** counts at once.
- When a collected bin starts filling again, it goes back to **Pending**.

The handler can choose **Pending** or **Collection Required**, but cannot mark a bin as collected. Only a driver can do that, and the sensor checks it first (see below).

Collection is also detected automatically for bins that no driver has. When a level falls by 20% or more and ends at 10% or lower, the bin becomes **Collected** and the pickup is saved in the history. Change these limits with `PICKUP_MIN_DROP` and `PICKUP_MAX_LEFT` in `config.js`.

### Simulated sensors

The backend acts as a sensor in every bin. Every 3 minutes each bin reports a level 0 to 25% higher, up to 100%, and a countdown on screen shows when. Nobody has to press anything. While no driver is on duty, a simulated truck also empties up to 3 of the fullest waiting bins (`TRUCK_BINS_PER_UPDATE`), and the sensor detects it. A dustbin with a real sensor is never changed by the simulator.

The handler changes the time on the **Settings** page, from 1 to 60 minutes. It is saved in the database and the countdown starts again at once, without a restart. Other open screens follow within 10 seconds. `SENSOR_MAX_RISE` in `backend/config.js` sets how much waste is added.

### Strange readings

| What the sensor says | What happens |
|---|---|
| More than 25 points higher in one step, for example 20% to 100% | **Suspect.** The old level stays. 2 more readings that agree (within 10 points) confirm it, a normal reading clears it, or the handler decides |
| Still full after a verified or approved collection, or full again in one step within 30 minutes of it | **Clean or check the sensor.** Ends with a reading below 76%, or when the handler presses **Sensor cleaned or repaired** or **Reading is right** |
| At least 3 times faster than in the 24 hours before, and at least 30 points within 30 minutes | **Filling much faster than usual.** Only a question for the handler |

No driver gets a dustbin with a Suspect reading, or with a full sensor that must be cleaned, until it is settled. A dustbin that fills fast is still collected. A stop that a driver already has stays with that driver, unless the handler says that the reading is wrong.

A citizen's report and a driver's problem (with the photo) keep the sensor level of that moment. On **To decide** the handler compares them and presses **Reading is right** or **Reading is wrong**. "Wrong" means that the sensor must be checked. Every answer is in the decision log.

All seven limits are on the **Settings** page under **Strange sensor readings**. The simulator adds up to 25% in one step, so a Suspect limit below 25 also marks simulated dustbins. A fall works as before: one more reading confirms it. The rules are in `backend/services/sensorCheckService.js`.

### Map and route

The **Route map** page shows every bin and a suggested round trip from the depot through all bins marked **Collection Required**. Tick "Also collect Medium bins" to add those. The order comes from nearest neighbour, then 2-opt; see [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md). Lines, distances and times follow roads (OSRM) and are kept in the database. If the road server does not answer, straight lines are used and the page says so. The background map comes from OpenStreetMap and needs internet; the markers and route work without it.

The **Fleet & Duty** page registers trucks and drivers and switches drivers Online or Offline. Every bin marked **Collection Required** goes to one online driver: overdue and High bins first, to the closest driver whose truck and shift have room, and each stop a driver already has counts as 1.5 km extra so the work is shared. Choose a driver on the Dashboard or Route map to highlight their stops. Everything is saved in the database, so all devices show the same.

**A bin stays locked to its driver until it is collected:**

- Going Offline keeps the stops. Going Online gives a driver only bins that nobody has.
- The database itself refuses a second driver for the same bin (`binId` is the primary key of the `assignments` table).
- The handler can release or move one stop (**Reassign** beside it) or press **Manage > Release all stops**, for example after a breakdown. A released stop goes to another online driver, or waits. It does not go back to the same driver until they go Offline and Online again.
- A driver completes a stop with **Mark as collected**. This works only for their own stops and only while they are on duty; off duty the button is hidden and the backend refuses the request. A pickup saved without a connection counts only if it was made on duty; otherwise the handler gets a message to look at the bin. The sensor and GPS check it first (next section).
- **Undo** appears for 10 seconds after collecting (`UNDO_SECONDS`). It puts back the waste, the lock, the place in the route and the history. It is refused if the bin has changed hands or was collected again, or after a restart of the backend.

The sample drivers start Offline, because a bin given to somebody who cannot log in would stay locked.

### Mark as collected: the sensor checks it

The stop becomes **Verifying** and stays locked. The backend waits for 3 new readings, uses the middle one (median), and compares:

| Result | What happens |
|---|---|
| At most 15%, and at least 20 points lower | **Verified**: collected |
| Above 15% up to 30%, and at least 20 points lower | **Partly collected**: the handler decides |
| Above 30% | **Rejected**: the stop stays with the driver |
| GPS missing or more than 100 m away, too few new readings within 5 minutes, sensor offline, or a smaller drop | The handler approves or rejects on **To decide** |

The handler can decide only about stops that reached the review, must give a reason (3 to 200 characters), and cannot decide while the sensor is still checking. The driver sees the reason for a rejection. Nothing is ever approved because time ran out. The handler changes all limits on **Settings**, and every decision is in the log on **To decide**. A simulated bin has no real waste, so the handler has **Demo: empty to ...%** buttons on **To decide** and on the page of the dustbin. A real sensor has no such buttons.

A phone that opens `http://<laptop IP>:5173` cannot share GPS, so there every collection goes to the handler. Use `https` for the automatic check.

### Truck space and trips

The handler enters the volume of each truck in litres (a truck type fills in a value that can be changed), its compaction, and the size of each dustbin. The load of a bin is its size x its expected fill level when the truck arrives / compaction. Collected plus assigned load stays within **90%** of the volume. Each driver also has a highest number of stops and a shift time.

What does not fit is planned for a later trip. At the depot the driver presses **Unloaded**; GPS or the handler confirms it, and the truck is empty again. Fleet & Duty shows a bar for each truck, and for every waiting bin the reason why nobody has it.

These rules are checked inside the same database transaction as every assignment, so two people pressing at once cannot break them.

### The route in Google Maps

On the driver's screen, **Open route in Google Maps** opens the stops in the order of the app, starting from where the phone is. It is a normal link and needs no API key.

- Google allows only a few stops in one link on a phone, so the route is split into **legs** of at most 4 places. **Next leg** shows the next one. When all stops of a leg are done, the app goes on to the next leg by itself.
- The depot is included after every trip, for unloading and at the end. Stops of later trips are only planned, so they can still change.
- When stops are added, taken away or put in another order, the links are made again and the driver sees "The route was updated". Google Maps itself keeps the old route until the driver opens it again.
- Opening Google Maps never marks a stop as collected.

### When something goes wrong

- **Can't collect:** the driver reports a blocked road, a damaged bin, a full truck or a breakdown, with a photo if they like. The handler decides on **To decide**.
- **Going off duty** (driver): the app asks why: breakdown, accident, health, no fuel, shift ended, or another reason with a note. Without a reason the backend refuses it. The handler sees it in the alert and in the decision log. A lost connection is shown as "Connection lost", and nobody is asked.
- **I can't continue** (driver): the same reasons. After a confirmation the driver goes off duty and the handler gets the alert below, with the reason. Without a connection the message waits on the phone, and the driver is asked to call.
- **Driver offline:** the handler gets one alert when a driver with uncollected bins goes off duty, cannot continue, or their app is not heard from for 1 minute ("Connection lost"). Within about 3 seconds a pop-up with a sound opens on every page (a browser allows sound only after the first click). After it is closed, a red message and a number beside **Fleet & Duty** stay until the driver is back or the bins are assigned. The phones in Settings get an SMS.
- **Automatic assignment:** the alert counts down 5 minutes (`AUTO_ASSIGN_SECONDS` in `backend/config.js`). If nobody assigned the bins and the driver did not return, the backend does it. The deadline is saved in the database, so it works with every browser closed and after a restart. It is cancelled when the driver returns or the handler assigns; if the handler moved only a part, the rest gets a new 5 minutes. All uncollected bins move, whatever their priority, fullest first: to one driver if one has room for all, otherwise to the driver who can take the most, and the others share the rest. What nobody can take is tried again every few seconds, and the alert says for each bin and driver what is in the way, for example "240 litres, free space: 120 litres". Bins that are Verifying or Partly collected, and bins that the driver reported as blocked or damaged, stay. **To decide** shows who got how much.
- **Assign now** (in the alert) and **Hand over** (beside every driver with open stops on **Fleet & Duty**): the window lists the pending bins, fullest first, and the drivers on duty with their distance to the nearest of these bins and, before and after, what the truck holds: collected + already assigned + new litres, the share of the usable capacity, and a bar. The handler picks one or more drivers, sees who gets each bin, and confirms. The reason is filled in when it answers an alert. Capacity and shift limits count, Verifying and Partly collected bins never move, and a bin always has one driver. What nobody can take stays with the old driver with the reason, and the alert stays open. The old driver is off duty afterwards. Everything is logged, and both drivers see a message (the new one also gets an SMS). If something changed in the meantime, for example because the driver is back, nothing moves.
- **Going on duty** gives a driver only bins that nobody has. It never takes assigned bins from somebody else.
- **Call driver:** opens the phone app with the number saved for the driver. It is on Fleet & Duty, the live map, the alert and the window for assigning.
- **Live map:** the page **Route map** starts with drivers on duty (and others who still have stops), when they were last seen, their stops in order, and High dustbins without a driver.
- **No connection:** the driver's actions are saved on the phone with their time, shown as **Pending**, and sent later. They are never verified offline. The driver page must already be open: it cannot be loaded without a connection.
- **Overdue:** a bin that is High for more than 2 hours is marked and given out first.

A phone may pause the website while another app, such as a map, is in front. After a minute the handler then gets "Connection lost". It goes away by itself when the driver opens the page again. **After 5 more minutes the driver's bins go to other drivers**, so drivers should return to the page from time to time.

### Reports, QR codes and SMS

- **Reports** shows what was collected, partly collected, rejected and missed on a day, and a **savings estimate**: the drivers' routes against a fixed daily route through all bins, in km, fuel and money. The handler sets mileage and fuel price there. The kilometres are worked out from the stops, not measured in the truck.
- **QR codes** (from **Dustbins**) prints one code for each bin. It opens a page without a login to report overflow or damage. A report needs a photo taken with the camera in the page (no gallery) and a phone within 10 m of the dustbin plus the GPS error, up to 20 m; the handler can change the 10 m. Each report gets a ticket number to follow on `/track`. For real phones, first enter the address of the website on **Settings**. Limits: 5 reports in 15 minutes from one address, 20 in an hour for one bin, photos up to 1 MB. Citizens on the same mobile network can share one address.
- **SMS:** drivers with a phone number hear about new stops, and the handler numbers on **Settings** about bins from 95% or reported as overflowing. Each dustbin is announced once per person until it is collected. The default is a test mode that sends nothing. To use another SMS company, write a file like `backend/services/sms/twilio.js`.

### Impact, hotspots, checklist, waste types, dumping site log and demo

- **Impact** compares the drivers' routes with a fixed daily route for today, 7 or 30 days: km, fuel, CO2, money and overflow incidents. All are estimates, the page shows the calculation, and it says when there is too little data. The handler changes mileage, fuel price and CO2 per litre.
- **Hotspots** (third button on **Route map**) shows the areas that fill fastest, a top 5, and where an extra or bigger bin would help. Collections and suspect readings do not count. Simulated data is marked.
- **Voice guidance:** the driver turns it on with a tap. It speaks the next stop in the driver's language, or shows the text if the phone has no voice for it.
- **Shift checklist:** fuel, tyres, brakes and lifting system before going on duty. A failed item blocks the driver until the handler approves it on **To decide**.
- **Waste types:** each bin is wet, dry or hazardous, and each truck accepts some of them (both start with a default: bins dry, trucks wet and dry). A bin never goes to a truck that does not accept it, and the page says why it waits.
- **Dumping site log** (on **Reports**): each unloading with truck, driver, time, site, type of waste and estimated volume, with filters. GPS at the site confirms it, or the handler.
- **Play the demo** (on **Dashboard**) plays a whole collection with invented data. It writes nothing to the database and sends no SMS.

### Languages

Choose a language on the login page (the 22 scheduled Indian languages and English). The choice is remembered in the browser; use **Change language** to change it.

The fonts (Inter, and Noto Sans for the other scripts) come from Google Fonts and need internet. Without it, the computer's own fonts are used.

The words are in `frontend/src/i18n/locales`, one file per language and one text per line, in the order listed in `i18n/index.js`. The translations were written by an AI and need checking by native speakers. The sample place names are translated too (`i18n/places.js`); places you add yourself show as typed.

### Your location (GPS)

The browser asks for your location as soon as the website opens. If you allow it, **Dustbins** sorts from where you are and the map shows a teal diamond. The collection route still starts at the depot. If you refuse, everything works from the depot.

The backend keeps only the latest position of each browser, under a random ID, and removes it after 24 hours without an update (`LOCATION_KEEP_HOURS` in `config.js`). No address lists everyone's location.

While a driver is on duty, their own device also sends its position every 30 seconds. Only the latest one is kept, and the handler sees it on Fleet & Duty.

Browsers allow location only on `localhost` or an `https` address, so a phone that opens `http://<your laptop's IP>:5173` cannot share it. If you once chose "Never allow", click the icon beside the web address and allow location there.

## 4. Test every feature

Automatic tests: run `npm test` in the `backend` folder (API, roles, sensor checks, strange readings, capacity, handover, reports, SMS, checklist, waste types, dumping site log, hotspots, impact, demo) and in the `frontend` folder (route, saved actions, languages). They use a temporary database, so your data is safe. `npm run test:simulator` in the main folder tests the simulator.

**A whole simulated day:** in the main folder run `npm run simulate -- --hours 8 --speed 60 --drivers 5 --bins 100` and open http://localhost:5601. Bot drivers, a bot handler and citizens use the real API, with their own database and port and without real SMS. It ends with a report and a comparison with a fixed daily route. [simulator/README.md](simulator/README.md) has all options and what it cannot show.

By hand:

1. **Dashboard:** check that the numbers load. Click a card to see only those bins.
2. **Sensors:** set the time to 1 minute on **Settings**, then wait for the countdown to reach zero. Fill levels rise by themselves, and colours and numbers change.
3. **Automatic collection:** at the same update, if no driver is on duty, up to 3 waiting bins drop to 0%, leave the list and appear in the history on Analytics.
4. **Dustbins:** bins are listed High, Medium, Low, closest to the driver first. Change "Driver location", try search, and click "Fill level" to sort.
5. **Add dustbin:** enter 150 as the fill level. It is refused. Then enter 55, and it is saved as Medium.
6. **Edit:** change the location name. The fill level cannot be edited, because the sensor sets it.
7. **Delete:** remove that bin.
8. **View (eye icon):** watch the fill level and "Last updated" change.
9. **Analytics:** check that the charts match your changes.
10. **Route map:** numbered markers and a line show the route, and the side panel lists the same stops. Tick "Also collect Medium bins" and the route grows.
11. **Two roles:** on Fleet & Duty, give a sample driver a username and password. Log in as that driver in a private window or on a phone, switch to **On duty**, and collect a stop. The handler sees the progress.
12. **Locking:** switch a second driver Online. The first driver keeps every stop. Then press **Manage > Release all stops** for the first driver, and the second one gets them.
13. **Sensor check:** as the driver press **Mark as collected**: the stop becomes Verifying. As the handler open **To decide** and press **Demo: empty to ...%** beside it. The result comes after about a minute. Without GPS, or too far away, the handler decides there.
14. **Truck space:** give a truck a small volume on Fleet & Duty. Its driver gets fewer stops, and the waiting bins say why.
15. **Citizen report:** open `/report/B001` in a private window, take a photo and send the report. The phone must be at the dustbin, or raise the distance on **Settings** for the demo. It appears on **To decide**, and `/track` shows its status.
16. **Strange reading:** open a simulated dustbin with a low level and press **Demo: sensor jumps to 100%**. It is marked **Suspect reading** and no driver gets it. Decide on **To decide**, or wait for the next update, which clears it.
17. **Checklist:** as a driver switch to **On duty** and mark one item as failed. The handler gets an alert and decides on **To decide**.
18. **Waste types:** set a bin to hazardous on **Dustbins**. No sample truck accepts it, and the reason is beside the bin on Fleet & Duty.
19. **Dumping site log:** as a driver press **Unloaded**. Without GPS at the depot, the entry on **Reports > Dumping site log** waits for the handler.
20. **Demo:** press **Play the demo** on the Dashboard. Try Pause and Start again.
21. **Backend off:** stop the backend. A red message appears within 10 seconds. Start it and press "Try again".

"Reset fleet data" on the Settings page restores only the trucks and drivers. "Reset sample data" in the side menu puts the first 15 bins and the sample trucks and drivers back. Use it before a demo. The logins of the handler and the sample drivers stay; drivers you added are deleted with their logins.

## 5. Problems and fixes

| Problem | Fix |
|---|---|
| `npm` or `node` is not recognised | Install Node.js, then close and reopen VS Code |
| "This project needs Node.js 22.13 or newer" | Install the LTS version from nodejs.org |
| "Cannot reach the backend" on the website | Run `npm start` in the `backend` folder and keep that terminal open |
| "Nobody can log in yet" or no login works | Run `npm run setup` in the `backend` folder |
| "Too many wrong passwords" | Wait 15 minutes, or restart the backend |
| "Port 5000 is already in use" | The backend is already running in another terminal. Close that one |
| PowerShell says "running scripts is disabled" | Use a Command Prompt terminal, or type `npm.cmd` instead of `npm` |
| Every collection goes to the handler | The phone shares no GPS. Allow location; on a phone this needs an `https` address |
| A driver gets no stops | Look at the reason beside the waiting bins on Fleet & Duty. A truck needs a volume |
| "Not by road" on the map | The road server did not answer. It is tried again after a few minutes |
| Port 5173 is busy | Vite picks another port. Use the address it prints |
| The data is a mess | Press "Reset sample data", or stop the backend, delete `backend/database/waste.db` and start again. Deleting the file also deletes all logins |

## 6. What is done and what is not

**Done:** driver and handler logins, shared fleet with locked stops, adjustable sensor time, dashboard, dustbin table (search, filter, sort, add, edit, delete, view), priority calculation, collection status, simulation, charts, collection history, map with road routes, a real ESP32 sensor, checks for strange readings, collections checked by sensor and GPS, truck capacity and trips, handover, offline actions, reports, QR codes, live citizen photos with tickets, impact dashboard, hotspots, voice guidance, shift checklist, waste types, dumping site log, demo mode, SMS, error messages, phone and tablet layouts, API tests.

**Not done:**

- Traffic. Road times come from OSRM without current traffic.
- Real sensors in every dustbin. One can be real, the others are simulated.
- Opening the driver page without a connection.
- HTTPS inside a local network: passwords travel unencrypted there. On Render and Netlify everything uses `https`.
- A page where the handler changes their own password. Use `npm run setup`.
