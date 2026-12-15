# EME Planner

[![CI](https://github.com/LouiseMcMahon/EME-Planner/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/LouiseMcMahon/EME-Planner/actions/workflows/ci.yml?query=branch%3Amain)
[![Test coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fgist.githubusercontent.com%2FLouiseMcMahon%2Fdce82fbbfb4cddcf425f2ec0c7c14e0e%2Fraw%2Fcoverage.json)](docs/DEVELOPMENT.md)
[![Mutation score](https://img.shields.io/endpoint?url=https%3A%2F%2Fgist.githubusercontent.com%2FLouiseMcMahon%2Fdce82fbbfb4cddcf425f2ec0c7c14e0e%2Fraw%2Fmutation.json)](docs/DEVELOPMENT.md)

**Work out when the Moon is really usable from your own garden, not from an imaginary flat horizon.**

Moonbounce (EME) needs the Moon to be above whatever is around your antenna: the house, the hedge, the neighbour's shed. A normal Moon calculator only knows about a perfectly flat horizon. EME Planner lets you describe your actual obstructions, then tells you when the Moon is clear of them, how noisy the sky will be behind it, whether the Sun is out of the way, and when you can share the Moon with another station to arrange a sked.

It runs in your web browser, works offline once loaded, and keeps your data on your own computer.

![The planner: Moon position now, link budget and the sky chart showing the Moon track against the obstructions](docs/images/planner.png)

## What it does for you

- **Finds your usable Moon time.** Draw the top edge of your obstructions all the way round, and the planner lists the windows when the Moon is above them, graded good / ok / poor by how much sky noise sits behind the Moon.
- **Shows you the sky.** The sky chart paints the Milky Way's radio noise at your frequency, marks the hot sources (Cassiopeia A, Cygnus A, the galactic centre and so on) and the quiet patches, and draws the Moon's track against your obstructions.
- **Keeps you away from the Sun.** Windows where the Sun is too close to your beam are left out.
- **Tells you if a QSO is possible.** Enter your antenna gain, power and receiver noise figure and the link budget says whether you should hear your own echo, and whether you could work a typical (or a specific) station in JT65, Q65, CW or your own mode.
- **Covers 6 m to 4 mm.** Every amateur band with EME contacts or echoes.
- **Plans skeds.** Add your partner's callsign or locator and see exactly when you both have the Moon, with Doppler shift and path loss along the way.
- **Maps who you can work.** The QSO map shades the world by how much of your Moon time a station in each square would share with you. Click anywhere to plan a sked with that spot.
- **Compares sites.** Got a back garden, a front drive and an allotment? Save each with its own obstructions and rank them by usable Moon hours.
- **Shows you round.** First time here, a short guided tour walks through the page (skip it if you know the tool). The ❓ Tour button at the top brings it back any time. The obstruction page has its own short tour, which points you to the phone scan first.

![The QSO map: the world shaded by how much of your Moon time a station there would share](docs/images/qsomap.png)

## Describing your obstructions

Anything that blocks the Moon (buildings, hedges, sheds, hills, masts, foliage) is an *obstruction*. There are three ways to tell the planner about them:

1. **Paint them.** Drag on the profile chart (with the picture from your phone scan behind it to trace) to set how high the obstructions are in each direction.
2. **Add blocks.** "From azimuth A to B, height H" for a house or a shed.
3. **Scan them with your phone.** Turn slowly on the spot with the camera pointed at the skyline and the planner builds the profile as you go, then offers a guess at what each part is made of.

Foliage is not always a wall. You can mark parts of the profile as deciduous or evergreen foliage, and the planner estimates the loss through it (lower in winter, higher in leaf) and counts it as usable when the loss is small enough.

![The obstructions page: a real, awkward back garden: the panorama photo behind the chart, with the house, deciduous foliage and evergreen foliage painted around the compass](docs/images/obstructions.png)

### A panorama of your garden, from your phone

You do not need a tripod, a special camera or a separate app. Open the live scan page on your phone, point the camera at the skyline and turn slowly on the spot. The planner uses the camera and the phone's motion sensors to work out where you are pointing, so as you turn it:

- traces the top edge of the obstructions and fills in your obstruction profile,
- paints the camera frames into a panorama picture, like the one below, which then sits behind the profile chart so you can see exactly what each part of the profile is,
- suggests what each obstruction is made of (solid, deciduous or evergreen foliage), which you can correct with a tap.

![A panorama built from a phone scan, turning on the spot in the garden](docs/images/phone-panorama.jpg)

The picture is a reference, not a photograph: the frames are stitched but not blended, so you can see the seams. It is there to check the profile against, and the profile does the work. Nothing is uploaded to anyone: the picture is kept on your own computer, and you can untick "Also save a small panorama picture" if you would rather not keep it. If you already have a 360° panorama photo taken from the antenna position, you can import that instead.

The phone browser only allows camera and motion sensors on a secure (HTTPS) address, so the scan needs the backend set up as described under Getting started. Scan again in summer and winter if your obstructions are deciduous, as the profile changes with the leaves.

## Getting started

You need nothing installed to look around. Either open `index.html` in a browser, or serve the folder:

```
python -m http.server 8765
```

and open <http://localhost:8765>. Then:

1. Enter your **locator** (such as `IO91wm`) or latitude and longitude, and pick your **band**.
2. Set your **obstructions** with "Configure obstructions…" under the sky chart.
3. Read the **windows** list and the sky chart. Move the slider to see the Moon at other times of the day.
4. Fill in **My antenna & radio** to switch on the link budget.
5. Add a **DX station** to see when you share the Moon.

Settings and obstructions are stored in your browser. To keep them safe, sync them between your PC and phone and use the live scan, run the optional backend (Node 18 or newer, nothing else to install):

```
npm start
```

It prints a private sign-in link the first time. For the phone camera scan you need an HTTPS address; the easy way is [Tailscale](https://tailscale.com/), which gives you a private one that only your own devices can reach. The step-by-step is in the [technical notes](docs/DEVELOPMENT.md#backend-saving-your-data).

## Can I trust the numbers?

The page called **Data & sources** (the link at the top of the app, or `data.html`) lists where every number comes from, how it is calculated, what is assumed and what has not been checked, with links to the published sources. Everything is labelled as published data, a published method, our assumption, or not verified, and nothing is presented as sourced when it is a guess. In short:

- The **Moon's position, distance and Doppler** are checked against NASA JPL Horizons.
- The **sky noise** comes from the 408 MHz Haslam all-sky map, scaled to your band.
- The **link budget** follows the ARRL Handbook, cross-checked against other sources and measured echoes. Where the sources disagree, the page says so.
- **Foliage loss** rests on ITU-R P.833 plus some assumptions of ours, clearly marked. Above 10 GHz, rain and dish accuracy are not modelled, so treat the margins there as rough.
- The **Faraday rotation estimate** is an optional prototype and is labelled as one.

## Your data stays yours

Everything is stored in your browser, or on your own computer if you run the backend. Nothing is uploaded anywhere. The only things that ever leave your machine are optional: a callsign lookup on QRZ if you set it up (only the callsign is sent), and the Faraday estimate, which downloads NOAA's public ionosphere maps (nothing about you is sent). Add `?sandbox=1` to the address to try things out in a completely separate scratch copy. A hosted version with accounts is being built (not live yet): without an account it keeps everything in your browser too, and the [Data & sources page](data.html) says what an account would store.

## More

- [Technical and developer notes](docs/DEVELOPMENT.md): every feature in depth, the backend, HTTPS, QRZ lookup, tests and mutation testing.
- `data.html`, in the app: data sources, assumptions and verification status.
- `node tools/screenshots.js` re-takes the pictures above using made-up demo data.
