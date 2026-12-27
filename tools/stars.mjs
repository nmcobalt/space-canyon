// Makes src/data/stars.json: every known star system within 50 light years.
//   node tools/stars.mjs <folder>
// The folder holds hyg.csv.gz (HYG 4.x, https://codeberg.org/astronexus/hyg) and planets.csv, from the NASA Exoplanet Archive:
//   https://exoplanetarchive.ipac.caltech.edu/TAP/sync?format=csv&query=select+pl_name,hostname,hip_name,hd_name,pl_orbsmax,
//   pl_bmasse,pl_rade,pl_eqt,pl_orbper,sy_dist,ra,dec,st_spectype,disc_year+from+pscomppars+where+sy_dist+<+15.4
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const LY = 3.261564;
const REACH = 50;
/** Stars closer together than this are one system. */
const TOGETHER = 0.1;

const parse = (text) => {
  const rows = text.split(/\r?\n/).filter(Boolean).map((line) => {
    const row = [];
    let cell = "";
    let quoted = false;
    for (const c of line) {
      if (c === '"') quoted = !quoted;
      else if (c === "," && !quoted) {
        row.push(cell.trim());
        cell = "";
      } else cell += c;
    }
    return [...row, cell.trim()];
  });
  const head = rows.shift();
  return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ""])));
};

const GREEK = Object.fromEntries(
  "Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho Sigma Tau Upsilon Phi Chi Psi Omega".split(" ").map((g) => [g.slice(0, 3), g]),
);
const OF = Object.fromEntries(
  `And Andromedae,Ant Antliae,Aps Apodis,Aqr Aquarii,Aql Aquilae,Ara Arae,Ari Arietis,Aur Aurigae,Boo Bootis,Cae Caeli,Cam Camelopardalis,Cnc Cancri,CVn Canum Venaticorum,CMa Canis Majoris,CMi Canis Minoris,Cap Capricorni,Car Carinae,Cas Cassiopeiae,Cen Centauri,Cep Cephei,Cet Ceti,Cha Chamaeleontis,Cir Circini,Col Columbae,Com Comae Berenices,CrA Coronae Australis,CrB Coronae Borealis,Crv Corvi,Crt Crateris,Cru Crucis,Cyg Cygni,Del Delphini,Dor Doradus,Dra Draconis,Equ Equulei,Eri Eridani,For Fornacis,Gem Geminorum,Gru Gruis,Her Herculis,Hor Horologii,Hya Hydrae,Hyi Hydri,Ind Indi,Lac Lacertae,Leo Leonis,LMi Leonis Minoris,Lep Leporis,Lib Librae,Lup Lupi,Lyn Lyncis,Lyr Lyrae,Men Mensae,Mic Microscopii,Mon Monocerotis,Mus Muscae,Nor Normae,Oct Octantis,Oph Ophiuchi,Ori Orionis,Pav Pavonis,Peg Pegasi,Per Persei,Phe Phoenicis,Pic Pictoris,Psc Piscium,PsA Piscis Austrini,Pup Puppis,Pyx Pyxidis,Ret Reticuli,Sge Sagittae,Sgr Sagittarii,Sco Scorpii,Scl Sculptoris,Sct Scuti,Ser Serpentis,Sex Sextantis,Tau Tauri,Tel Telescopii,Tri Trianguli,TrA Trianguli Australis,Tuc Tucanae,UMa Ursae Majoris,UMi Ursae Minoris,Vel Velorum,Vir Virginis,Vol Volantis,Vul Vulpeculae`
    .split(",")
    .map((s) => [s.slice(0, 3), s.slice(4)]),
);

/** Its names, the best known one first. */
const namesOf = (s) => {
  const names = [];
  if (s.proper) names.push(s.proper);
  const [, letter, n] = /^([A-Z][a-z]{1,2})-?(\d)?/.exec(s.bayer) ?? [];
  if (GREEK[letter] && OF[s.con]) names.push(`${GREEK[letter]}${n ? n : ""} ${OF[s.con]}`);
  if (s.flam && OF[s.con]) names.push(`${s.flam} ${OF[s.con]}`);
  const gl = /^(Gl|GJ|NN|Wo)\s*([\d.]+)/.exec(s.gl);
  if (gl) names.push(`${gl[1] === "Gl" ? "Gliese" : "GJ"} ${gl[2]}`);
  if (s.hd) names.push(`HD ${s.hd}`);
  if (s.hip) names.push(`HIP ${s.hip}`);
  return names;
};

/** O B A F G K M, L for brown dwarfs, D for white dwarfs. */
const classOf = (spect, ci, lum) => {
  const s = spect.replace(/^(sd|esd|usd|d|g)(?=[A-Zmk])/, "").toUpperCase();
  if (/^D/.test(s)) return "D";
  // Old spectra call some red dwarfs K: their colour knows better.
  if (s[0] === "K" && +ci >= 1.42 && lum < 0.06) return "M";
  if (/^[OBAFGKM]/.test(s)) return s[0];
  if (/^[LTY]/.test(s)) return "L";
  if (ci !== "" && +ci < 0.6 && lum < 0.05) return "D";
  if (ci !== "") return +ci < 0.3 ? "A" : +ci < 0.58 ? "F" : +ci < 0.8 ? "G" : +ci < 1.38 ? "K" : "M";
  return "M";
};

const folder = process.argv[2];
const stars = parse(gunzipSync(readFileSync(`${folder}/hyg.csv.gz`)).toString())
  .filter((s) => +s.dist * LY <= REACH + 1)
  .map((s) => ({ at: [+s.x * LY, +s.y * LY, +s.z * LY], names: namesOf(s), lum: +s.lum || 0, class: classOf(s.spect, s.ci, +s.lum), base: s.base.replace(/\s+/g, " "), hip: s.hip, hd: s.hd, gl: /[\d.]+/.exec(s.gl)?.[0] }));

// Planets, by star.
const hosts = new Map();
for (const p of parse(readFileSync(`${folder}/planets.csv`, "utf8"))) {
  const list = hosts.get(p.hostname) ?? [];
  list.push(p);
  hosts.set(p.hostname, list);
}
const place = (p) => {
  const [a, d, r] = [(+p.ra * Math.PI) / 180, (+p.dec * Math.PI) / 180, +p.sy_dist * LY];
  return [r * Math.cos(d) * Math.cos(a), r * Math.cos(d) * Math.sin(a), r * Math.sin(d)];
};
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
let added = 0;
for (const [host, planets] of hosts) {
  const p = planets[0];
  const at = place(p);
  const hip = /\d+/.exec(p.hip_name)?.[0];
  const hd = /\d+/.exec(p.hd_name)?.[0];
  const gl = /^(?:GJ|Gl|Gliese)\s*([\d.]+)/.exec(host)?.[1];
  let star = stars.find((s) => (hip && s.hip === hip) || (hd && s.hd === hd) || (gl && s.gl === gl)) ?? stars.filter((s) => gap(s.at, at) < 0.8).sort((a, b) => gap(a.at, at) - gap(b.at, at))[0];
  if (!star) {
    star = { names: [host], lum: 0.0008, class: classOf(p.st_spectype, "", 0), base: "" };
    stars.push(star);
    added++;
  }
  // The archive measures distances anew; the catalogue is older.
  star.at = at;
  star.planets = planets
    .sort((a, b) => (+a.pl_orbper || 1e9) - (+b.pl_orbper || 1e9))
    .map((q) => [q.pl_name, q.pl_rade ? +(+q.pl_rade).toFixed(2) : 0, q.pl_eqt ? Math.round(+q.pl_eqt) : 0]);
}

// Stars that belong together become one system, named after the brightest.
stars.sort((a, b) => b.lum - a.lum);
const systems = [];
for (const s of stars) {
  if (Math.hypot(...s.at) > REACH) continue;
  const home = systems.find((o) => (s.base && s.base === o.base) || gap(o.at, s.at) < TOGETHER);
  if (home) {
    home.count++;
    if (s.planets) home.planets = [...(home.planets ?? []), ...s.planets];
  } else systems.push({ ...s, count: 1 });
}
const RENAME = { "Rigil Kentaurus": "Alpha Centauri", Ran: "Epsilon Eridani" };
/** Written down wrongly, or for a pair of which only one is meant. */
const RECLASS = { Capella: "G" };
const used = new Set();
// From the equator of the Earth to the plane of the galaxy: x to its middle, z to its north.
const M = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [0.4941094279, -0.44482963, 0.7469822445],
  [-0.867666149, -0.1980763734, 0.4559837762],
];
const out = systems
  .sort((a, b) => Math.hypot(...a.at) - Math.hypot(...b.at))
  .map((s) => {
    let [name, other = ""] = s.names;
    if (RENAME[name]) [name, other] = [RENAME[name], name];
    if (s.count > 1 || !/^[GH]/.test(name)) name = name.replace(/ [AB]$/, "");
    while (used.has(name)) name += "′";
    used.add(name);
    const at = M.map((r) => +(r[0] * s.at[0] + r[1] * s.at[1] + r[2] * s.at[2]).toFixed(2));
    return [name, other, ...at, RECLASS[name] ?? s.class, +s.lum.toPrecision(2), s.count, s.planets ?? []];
  });
writeFileSync(new URL("../src/data/stars.json", import.meta.url), `[\n${out.map((s) => JSON.stringify(s)).join(",\n")}\n]\n`);
console.log(`${stars.length} stars (${added} from the planet table), ${out.length} systems, ${out.filter((s) => s[8].length).length} with planets`);
