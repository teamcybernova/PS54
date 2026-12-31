// CivicLoop: measures how full a dustbin is with an ESP32 and an ultrasonic sensor.
// Every 20 seconds it sends the distance from the lid to the waste. The backend knows the
// distances for "empty" and "full" and works out the fill level.
//
// Board: "ESP32 Dev Module". No extra libraries are needed.
// Wiring and setup: docs/SENSOR_SETUP.md. Copy config.example.h to config.h first.
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <algorithm>
#include "config.h"

const int TRIG_PIN = 5;
const int ECHO_PIN = 18;  // through the voltage divider: this pin must never get 5 V
const int LED_PIN = 2;    // on most boards the blue LED: lights up when the server accepted a reading

const unsigned long SEND_EVERY_MS = 20000;
const unsigned long WIFI_WAIT_MS = 15000;
const int PINGS = 7;                     // the middle one of 7 measurements is sent
const unsigned long ECHO_WAIT_US = 25000; // about 4 m, the most the sensor can measure

// One measurement in cm, or -1 when there is no echo.
float measureOnce() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(3);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  unsigned long echo = pulseIn(ECHO_PIN, HIGH, ECHO_WAIT_US);
  return echo == 0 ? -1 : echo * 0.0343f / 2;  // sound travels 0.0343 cm in a microsecond, there and back
}

// The median, so one bad echo does not matter. -1 when most measurements failed.
float measure() {
  float good[PINGS];
  int count = 0;
  for (int i = 0; i < PINGS; i++) {
    float cm = measureOnce();
    if (cm > 0) good[count++] = cm;
    delay(60);  // wait until the old echo is gone
  }
  if (count <= PINGS / 2) return -1;
  std::sort(good, good + count);
  return good[count / 2];
}

bool connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return true;
  Serial.print("Connecting to Wi-Fi");
  WiFi.disconnect();
  WiFi.begin(WIFI_NAME, WIFI_PASSWORD);
  for (unsigned long start = millis(); millis() - start < WIFI_WAIT_MS;) {
    if (WiFi.status() == WL_CONNECTED) {
      Serial.print(" connected: ");
      Serial.println(WiFi.localIP());
      return true;
    }
    delay(500);
    Serial.print(".");
  }
  Serial.println(" failed. Trying again later.");
  return false;
}

void send(float cm) {
  // "null" tells the server that the sensor heard nothing: it is then shown as faulty, not offline.
  String body = cm < 0 ? String("{\"distanceCm\":null}") : "{\"distanceCm\":" + String(cm, 1) + "}";
  HTTPClient http;
  http.setConnectTimeout(5000);
  http.setTimeout(8000);

#ifdef ROOT_CA
  WiFiClientSecure client;
  client.setCACert(ROOT_CA);
#else
  WiFiClient client;
#endif
  if (!http.begin(client, SERVER_URL)) {
    Serial.println("SERVER_URL is not valid.");
    return;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_KEY);
  int code = http.POST(body);
  Serial.printf("%s -> %d %s\n", body.c_str(), code, code > 0 ? http.getString().c_str() : http.errorToString(code).c_str());
  digitalWrite(LED_PIN, code == 200 ? HIGH : LOW);
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(LED_PIN, OUTPUT);
  WiFi.mode(WIFI_STA);
}

void loop() {
  unsigned long start = millis();
  float cm = measure();
  if (connectWifi()) send(cm);
  unsigned long used = millis() - start;
  if (used < SEND_EVERY_MS) delay(SEND_EVERY_MS - used);
}
