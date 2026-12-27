import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Autopilot } from "./autopilot";
import { Cordon } from "./cordon";
import { STARTER } from "./data";
import { Flight, idle } from "./flight";
import { Hunt } from "./hunt";
import type { Hunter } from "./hunter";
import { bearing, Rwr } from "./rwr";
import { Battery } from "./turrets";
import { World } from "./world";

const DT = 1 / 120;

const all = (seed = 1, kind: "canyon" | "trench" = "canyon"): { f: Flight; h: Hunt; b: Battery; c: Cordon; r: Rwr; listen: (seconds: number) => void } => {
  const f = new Flight(new World(seed, kind), STARTER);
  const [h, b, c, r] = [new Hunt(f), new Battery(f), new Cordon(f), new Rwr(f)];
  const listen = (seconds: number): void => {
    for (let t = 0; t < seconds; t += DT) r.step(DT, h, b, c);
  };
  return { f, h, b, c, r, listen };
};

describe("warning receiver", () => {
  it("tells where somebody is as the pilot sits, whichever way up", () => {
    const me = new Vector3(5, 6, 7);
    const level = new Quaternion();
    const see = (x: number, y: number, z: number, q = level): ReturnType<typeof bearing> => bearing(new Vector3(x, y, z).add(me), me, q);
    expect(see(0, 0, -50).round).toBeCloseTo(0);
    expect(see(50, 0, 0).round).toBeCloseTo(Math.PI / 2);
    expect(see(-50, 0, 0).round).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(see(0, 0, 50).round)).toBeCloseTo(Math.PI);
    expect(see(0, 30, -30).up).toBeCloseTo(Math.PI / 4);
    // Upside down, right is left.
    const over = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
    expect(see(50, 0, 0, over).round).toBeCloseTo(-Math.PI / 2);
  });

  it("hears an enemy behind, then its aim, then its guns", () => {
    const { f, h, r, listen } = all();
    const foe = h.arrive();
    foe.place(f.pos.clone().add(new Vector3(0, 0, 90)), 0, f.speed);
    listen(0.2);
    expect([...r.contacts.values()].map((c) => [c.kind, c.threat])).toEqual([["ship", 1]]);
    expect(r.events.map((e) => e.type)).toEqual(["new"]);
    h.foes[0]!.pilot.lock = 0.8;
    (h.foes[0]!.pilot as Hunter).mode = "chase";
    listen(0.2);
    expect(r.threat).toBe(2);
    foe.guns.launch(foe.pos, f.pos, 0);
    listen(0.2);
    expect(r.threat).toBe(3);
    expect(r.events.map((e) => e.type)).toEqual(["new", "aims", "fires"]);
  });

  it("knows nothing of who is behind rock, far away or gone, and forgets who was there", () => {
    const { f, h, r, listen } = all();
    const foe = h.arrive();
    foe.place(f.pos.clone().add(new Vector3(0, 0, 90)), 0, f.speed);
    listen(0.2);
    expect(r.contacts.size).toBe(1);
    foe.pos.y -= 400;
    listen(0.2);
    expect(r.threat).toBe(0);
    listen(2);
    expect(r.contacts.size).toBe(0);
    foe.pos.copy(f.pos).z += 2000;
    listen(0.2);
    expect(r.contacts.size).toBe(0);
  });

  it("warns of every gun outside at once, and of none from inside", () => {
    const { f, c, r, listen } = all();
    c.step(DT);
    listen(0.2);
    expect(r.contacts.size).toBe(0);
    f.pos.y += 400;
    for (let t = 0; t < 0.4; t += DT) c.step(DT);
    listen(0.2);
    expect(r.contacts.size).toBeGreaterThan(3);
    expect(r.threat).toBe(2);
    for (let t = 0; t < 0.6; t += DT) c.step(DT);
    listen(0.2);
    expect(r.threat).toBe(3);
  });

  it("no turret on the way hits a pilot it did not warn", () => {
    const { f, h, b, c, r } = all(7, "trench");
    const pilot = new Autopilot();
    let shots = 0;
    for (let t = 0; t < 40 && f.alive; t += DT) {
      f.shield = 100;
      f.step(DT, f.alive ? pilot.step(DT, f) : idle());
      f.world.step(DT, -f.pos.z);
      b.step(DT);
      r.step(DT, h, b, c);
      for (const e of b.events.splice(0)) {
        if (e.type !== "shot") continue;
        shots++;
        expect([...r.contacts.values()].some((k) => k.kind === "gun" && k.pos.distanceTo(e.from) < 1 && k.threat >= 2)).toBe(true);
      }
    }
    expect(shots).toBeGreaterThan(2);
  });
});
