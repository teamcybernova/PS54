// Copy this file to "config.h" in the same folder and fill it in.
// config.h is in .gitignore, because it holds your Wi-Fi password and the device key.
#pragma once

#define WIFI_NAME      "your-wifi-name"      // 2.4 GHz only: the ESP32 cannot use 5 GHz
#define WIFI_PASSWORD  "your-wifi-password"

// The computer that runs the backend. Not "localhost": that would be the ESP32 itself.
// Find the address with "ipconfig" (IPv4 Address).
#define SERVER_URL     "http://192.168.1.5:5000/api/ingest/readings"

// From the website: Dustbins > the dustbin > Sensor > Connect a real sensor.
#define DEVICE_KEY     "paste-the-device-key-here"

// Only for an https:// SERVER_URL: the root certificate (PEM) of that website.
// #define ROOT_CA "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\n"
