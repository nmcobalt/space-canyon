# Space Canyon

Fly a small ship from inside the cockpit, down a canyon full of guns, to the core at its end, and destroy it. It runs in the browser. There is nothing to install.

A game by **[Νίκος Μαυρομάτης (Nick Mavromatis)](https://www.nickmavromatis.gr/)**.

This is an early version, put online to hear what you think: what was fun, what was too hard, what was confusing, what broke. Please open an issue here and say which course it was and what you flew with (mouse, keyboard, gamepad, joystick or phone).

## What is in it

- **Six courses:** a red canyon, a channel on a moon, a passage through polar ice, a cave, and a giant spaceship, along its outside and inside it. Each is 8 to 10 km long and different every time. There are guns on the walls, missiles, other pilots, tunnels that lead off and come back, and a ring of guards round the core.
- **With or without enemies:** "Enemies" in the menu takes away every gun, missile, guard and other pilot. The course stays the same, and all there is to destroy is the core at its end. Such flights have records of their own.
- **Hangar:** what you earn on the way buys other ships, shields, engines, boost, weapons, flares and modules.
- **Galaxy map:** the real stars within 50 light years of the Sun, with the planets that are known. Farther out it pays more, and it is more dangerous.

Everything you see, and every sound but the music, is made by code while you play.

## Controls

A keyboard and mouse, a gamepad, a joystick, or a phone or tablet. Connect a gamepad first and press one of its buttons, or the browser does not see it.

| Gamepad | Keyboard and mouse | |
| --- | --- | --- |
| Left stick | Mouse or W A S D | Steer. Stick back lifts the nose, as in a plane; Y turns that round. On the keyboard W lifts it, and I lets the two keys change places. The menu has a button for it too |
| RT / LT | Wheel or R / F | Faster / slower. Let go, and the ship keeps its speed |
| A | Right click or Space | Boost |
| X | Left click or X | Laser |
| B or Back | Middle click or V | Flares against missiles. Hold for many |
| LB / RB | Q / E | Roll, all the way round |
| Right stick | Arrows | Small thrusters: slide to the sides, up and down |
| Right stick pressed and moved | Shift and arrows | Look around |
| Start | Esc | Pause |

The mouse is a stick that stays where it is put: moving it pushes a white dot out of the middle of the glass, and the nose goes that way, the harder the farther out the dot is. Back in the middle the ship flies straight on. "Mouse steers" in the menu sets how far the mouse has to go, or that it only fires, and I turns up and down round. Esc gives the pointer back and pauses.

In the menu: Enter or A flies, H or LB is the hangar, G or RB the galaxy map, C or X the next course, E turns the enemies off and on, M the sound.

### Phone and tablet

Hold it on its side: upright the flight waits. The left thumb steers from wherever it comes down, the right one has the buttons: faster and slower, flares, boost, fire. The round arrows at the edges roll the ship. Or the phone is the stick itself: the menu has a button for that, and then thumb and arrows are gone. Turned like a steering wheel the ship leans with it and flies a curve; with its top edge towards the pilot the nose goes up, away from them it goes down, or the other way round; and however it is held when the flight goes on is straight ahead. That comes from the gyroscope, or from the weight of the phone where there is none. If the browser keeps its motion sensors to itself, the buttons stay. Thumb up lifts the nose, and the menu can turn that round. On the map tap a star, drag to turn and use two fingers to zoom.

It is an easier game there. All ships are a third slower, rock costs a quarter and bolts and missiles less than a third (`src/device.ts`). About half as much stands in the way, the way is a little wider, there are half as many guns, enemies come later and with half the shield, the guns help more with the aim, and flares go by themselves when a missile is near (`easy` in `src/core/course.ts`). The guns outside, above the edge, forgive as little as ever. The world is drawn with fewer pixels than the screen has, a shorter view and coarser shadows and clouds, without the canyon mirrored in the water, and nothing stands outside the canyon: no rocks on its edge, no city on the skin of the ship (`bare` in `src/core/world.ts`). If the phone still cannot keep up, more of the pixels go. The hologram is laid over all that with every pixel of the screen, so it stays sharp. "Full screen" in the menu fills the screen or gives it back. An iPhone lets no page do that: there the button tells how to put the game on the Home Screen, and from its icon it opens without the bars of the browser (`public/manifest.webmanifest`, `src/whole.ts`). Older iPhones and iPads may have no music, because they cannot read Ogg files.

These are the usual keys. "Change the keys" in the menu puts everything the ship does on the ones you like: choose what to change, press the key. If something else was on it, the two change places. Esc and the keys of the menus stay as they are.

For a joystick with a throttle lever choose "Set up the joystick" in the menu. It asks for one axis after another, and each can have its own dead zone.

A few hints: rock is much harder than guns. Stay below the edge of the canyon. Brake when somebody is behind you, and they shoot past. The core takes more than one run.

Credits, ships and records are kept in your browser and are sent nowhere.

## Run it yourself

Node 24:

```
npm install
npm run dev
```

It opens at http://localhost:5200. `?seed=42` in the address always gives the same canyon, and `&course=` picks the course: `canyon`, `moon`, `ice`, `cave`, `trench` or `shaft`. `&enemies=0` flies it without enemies.

`npm run phone` opens it to other devices in the same Wi-Fi and prints the address for them. Phones tell how they are turned only to a page that came over https: put a certificate into `.cert/key.pem` and `.cert/cert.pem` for that. `?touch` shows on a computer what a phone shows, and `?light=0` draws everything on a phone too.

`npm test` runs the tests, which takes some two minutes. `npm run build` makes `dist/`, which runs in any folder of a web server. `.github/workflows/pages.yml` does that at every push to `main` and puts it on GitHub Pages.

Written in TypeScript with [Three.js](https://threejs.org/). `src/core` is the game without any picture: flight, courses, enemies, shop. `src/render` draws it, `src/audio.ts` makes the sounds, `src/touch.ts` has the controls on the screen, `src/tilt.ts` flying by moving the phone, `src/device.ts` decides who gets them and who gets the lighter picture, and `src/main.ts` holds it all together.

## Credits

- Game: [Νίκος Μαυρομάτης](https://www.nickmavromatis.gr/).
- Music: made with [ACE-Step 1.5](https://github.com/ace-step/ACE-Step-1.5).
- Stars: [HYG database](https://www.astronexus.com/projects/hyg) by David Nash, CC BY-SA 4.0. `src/data/stars.json` is made from it and is under the same licence. More in [src/data/README.md](src/data/README.md).
- Planets: [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu).
- The Earth on the map: Blue Marble by NASA, heights ETOPO1 by NOAA.

## Rights

Copyright © 2026 [Νίκος Μαυρομάτης (Nick Mavromatis)](https://www.nickmavromatis.gr/). **All rights reserved.** Play it, and look at the source if you like, but do not copy, change, publish or use any of it without permission. This is not open source. The whole text, and what belongs to others, is in [LICENSE](LICENSE).
