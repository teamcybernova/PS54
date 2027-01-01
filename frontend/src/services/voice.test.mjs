import test from "node:test";
import assert from "node:assert/strict";
import { createAnnouncer, pickVoice } from "./voice.js";

const voice = (lang) => ({ lang, name: lang });
const stop = (id, text = id) => ({ id, text });

test("a voice of the driver's language: the Indian one first, never another language", () => {
  const voices = [voice("en-US"), voice("en-IN"), voice("hi_IN"), voice("bn-BD")];
  assert.equal(pickVoice(voices, "en").lang, "en-IN");
  assert.equal(pickVoice(voices, "hi").lang, "hi_IN");
  assert.equal(pickVoice(voices, "bn").lang, "bn-BD");
  assert.equal(pickVoice(voices, "sat"), null);
  assert.equal(pickVoice([voice("kok-IN")], "ks"), null);
  assert.equal(pickVoice([], "en"), null);
});

test("nothing is spoken before the driver turns it on", () => {
  const said = [];
  const guide = createAnnouncer((text) => said.push(text));
  guide.show(stop("B001"));
  guide.repeat(stop("B001"));
  assert.deepEqual(said, []);
  guide.turnOn(stop("B001"));
  assert.deepEqual(said, ["B001"]);
});

test("only a new stop is spoken, not a new fill level", () => {
  const said = [];
  const guide = createAnnouncer((text) => said.push(text));
  guide.turnOn(stop("B001", "one 80%"));
  guide.show(stop("B001", "one 90%"));
  guide.show(stop("B002", "two"));
  guide.show(stop("B002", "two"));
  guide.show(stop("B001", "one 95%"));
  assert.deepEqual(said, ["one 80%", "two", "one 95%"]);
});

test("Repeat says it again with the newest level, and off means silent", () => {
  const said = [];
  const guide = createAnnouncer((text) => said.push(text));
  guide.turnOn(stop("B001", "80%"));
  guide.repeat(stop("B001", "90%"));
  guide.turnOff();
  guide.show(stop("B002"));
  guide.repeat(stop("B002"));
  assert.deepEqual(said, ["80%", "90%"]);
});

test("turned on without a stop: the first stop that arrives is spoken, also the same one after a break", () => {
  const said = [];
  const guide = createAnnouncer((text) => said.push(text));
  guide.turnOn(null);
  guide.show(stop("B001"));
  guide.show(null);
  guide.show(stop("B001"));
  assert.deepEqual(said, ["B001", "B001"]);
});
