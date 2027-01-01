// CITIZENS who see an overflowing dustbin and use its QR code: the same public addresses, photo, place and token as
// the real page. Sometimes one of them reports a dustbin that is fine.
import { PHOTO } from "./driverBot.js";
import { MINUTE } from "./world.js";

export const STEP_MS = 5 * MINUTE;
const FALSE_SHARE = 0.005; // of the chance for a dustbin that overflows

export class Citizens {
  reports = 0;
  constructor({ api, clock, world, random, chance, log }) { Object.assign(this, { api, clock, world, random, chance, log }); }

  async step() {
    const { now } = this.clock;
    this.world.advance(now);
    for (const bin of this.world.bins.values()) {
      const perStep = (this.chance * STEP_MS) / (60 * MINUTE) * (bin.isOver ? 1 : FALSE_SHARE);
      if (this.random.chance(`citizen:${bin.id}:${now}`, perStep)) await this.#report(bin);
    }
  }

  async #report(bin) {
    const part = (name) => 1 + Math.floor(this.random.of(`${name}:${this.reports}`) * 250);
    this.reports++;
    const headers = { "X-Forwarded-For": `10.${part("a")}.${part("b")}.${part("c")}` }; // everybody has another address
    const token = await this.api.send("POST", `/public/bins/${bin.id}/token`, { headers });
    if (token.code !== 201) return;
    await this.api.send("POST", `/public/bins/${bin.id}/reports`, {
      headers, body: { kind: "overflow", photo: PHOTO, token: token.data.token, latitude: bin.latitude + 0.00004, longitude: bin.longitude, accuracy: 8 },
    });
    this.log("citizen", `A citizen reports ${bin.id} (${bin.location}) as overflowing${bin.isOver ? "" : ", but it is not"}.`);
  }
}
