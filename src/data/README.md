`stars.json` is made by `node tools/stars.mjs` from two sources:

- **HYG star database 4.2** by David Nash (astronexus), https://www.astronexus.com/projects/hyg, licence [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Changed: only stars within 50 light years, stars that belong together joined, positions turned to the plane of the galaxy.
- **NASA Exoplanet Archive**, https://exoplanetarchive.ipac.caltech.edu, table PSCompPars, read on 25 December 2026. It is operated by the California Institute of Technology, under contract with NASA under the Exoplanet Exploration Program.

`stars.json` is therefore shared under CC BY-SA 4.0 too. That is about this file, not about the code that reads it.

One system to a line: name, other name, x, y, z in light years (x to the middle of the galaxy, z to its north), class, light (Sun = 1), stars, planets (name, size with Earth = 1, kelvin; 0 is unknown).
