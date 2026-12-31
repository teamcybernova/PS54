// Every language file has one line for each key, in the same order, with the same {placeholders}.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const lines = (file) => read(`./locales/${file}`).trim().split(/\r?\n/);
const keys = read("./index.js").match(/const KEYS = `([^`]+)`/)[1].trim().split(/\s+/);
const english = lines("en.txt");
const holders = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();

test("there is one English text for each key, and no key twice", () => {
  assert.equal(english.length, keys.length);
  assert.equal(new Set(keys).size, keys.length);
});

for (const file of readdirSync(new URL("./locales/", import.meta.url))) {
  test(`${file} is complete`, () => {
    const own = lines(file);
    assert.equal(own.length, keys.length);
    const wrong = keys.filter((key, i) => !own[i].trim() || holders(own[i]) !== holders(english[i]));
    assert.deepEqual(wrong, []);
  });
}
