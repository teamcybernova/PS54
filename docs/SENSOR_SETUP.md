# Real sensor: ESP32 with an ultrasonic sensor

One dustbin can have a real sensor. All others stay simulated, and the simulator never changes the real one.

![Wiring](sensor-wiring.svg)

## 1. Parts

- ESP32 board (ESP32 Dev Module or DevKit V1) and a USB cable that carries data
- Ultrasonic sensor: HC-SR04. Outdoors, the waterproof JSN-SR04T is better, but it cannot measure closer than about 20 cm
- Resistors: 1 kΩ and 2 kΩ (or 10 kΩ and 20 kΩ), a breadboard and wires

## 2. Wiring

| Sensor | ESP32 |
|---|---|
| VCC | 5V (VIN) |
| TRIG | GPIO 5 |
| ECHO | through R1 (1 kΩ) to GPIO 18, and from GPIO 18 through R2 (2 kΩ) to GND |
| GND | GND |

**The voltage divider is needed when the ECHO pin gives 5 V**, as on the normal HC-SR04 and the JSN-SR04T. An ESP32 pin takes 3.3 V at most. With 1 kΩ and 2 kΩ, 5 V becomes 3.3 V. If you have a multimeter, check the point between the resistors before you connect GPIO 18.

A 3.3 V sensor (HC-SR04P, RCWL-1601) goes to 3V3 and needs no resistors.

Mount the sensor under the lid, looking straight down, at least 5 cm from the sides.

## 3. Get the device key

1. Start CivicLoop and log in as the handler.
2. **Dustbins** > open the dustbin > **Sensor** > **Connect a real sensor**.
3. Measure with a ruler from the sensor to the bottom (**Distance when empty**), and to where the waste should be when it is full (**Distance when full**). They can be changed later.
4. Copy the **device key**. It is shown only once. If you lose it, press **New key**.

## 4. Program the ESP32

1. Install the Arduino IDE 2 from https://www.arduino.cc/en/software.
2. **Boards Manager**: search "esp32" and install the one by Espressif Systems.
3. Open `esp32/civicloop_sensor/civicloop_sensor.ino`.
4. Copy `config.example.h` to `config.h` in the same folder. Fill in the Wi-Fi name, its password, the address and the key.
   - The address is `http://<IP of the laptop>:5000/api/ingest/readings`. Type `ipconfig` in a terminal and use the IPv4 address.
   - `config.h` is in `.gitignore`. Do not put it on GitHub.
5. **Tools > Board > ESP32 Dev Module**, choose the port, press **Upload**. If it says "Connecting...", hold the BOOT button.
6. Open **Serial Monitor** at 115200. Every 20 seconds you should see `{"distanceCm":63.4} -> 200 {"accepted":true,"level":45.8}`.

## 5. Test without an ESP32

```
curl -X POST http://localhost:5000/api/ingest/readings -H "Content-Type: application/json" -H "X-Device-Key: YOUR_KEY" -d "{\"distanceCm\": 60}"
```

## What the backend does with a reading

| Reading | Result |
|---|---|
| Closer than 2 cm, or more than 10 cm past "empty" | Ignored (`outOfRange`) |
| `null`: no echo | Ignored (`noEcho`). Shown as **No usable reading** |
| More than 25 points above the last level | **Suspect** (`jump`): the old level stays and no driver is sent. It counts when 2 more readings are within 10 points of it, or when the handler confirms it. Both numbers are on the **Settings** page |
| More than 25 points below the last level | Waits. It counts when the next reading is within 10 points of it, so one bag or hand in front of the sensor is ignored (`jump`) |
| Nothing for 3 minutes | The dustbin is shown as **Offline** |

Ignored readings stay in the history with their reason. The limits are in `backend/config.js`.

## Problems

| Problem | Fix |
|---|---|
| `-> -1 connection refused` or a timeout | Wrong IP address, backend not running, or Windows Firewall blocks port 5000. Allow Node.js on private networks. The laptop and ESP32 must be on the same Wi-Fi |
| `-> 401` | Wrong key. Press **New key** and upload again |
| `-> 429` | More than one reading in 3 seconds, or many wrong keys |
| Wi-Fi never connects | The ESP32 works only with 2.4 GHz |
| Always `null` | Check TRIG and ECHO, and that VCC has 5 V |
| Level is wrong | Measure "empty" and "full" again on the website. No new upload is needed |

The key and the readings travel unencrypted over `http`. That is fine on your own Wi-Fi. Over the internet use an `https` address and set `ROOT_CA` in `config.h`.
