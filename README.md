# E.ON Next EV Card

A Home Assistant dashboard card that draws your car on the drive, plugged into its charger, and animates it from the [E.ON Next Home](https://github.com/callumeveratt/ha-eon-next-home) integration.

> Early version. Unofficial: not affiliated with or endorsed by E.ON or any car maker.

## What it shows

| The car is… | The card shows |
|---|---|
| In a planned charging slot | Energy flowing down the cable, battery cells filling, a countdown to the end of the slot |
| Boost charging | The same in amber, faster |
| Waiting for a slot | A countdown and a timeline of the plan |
| Plugged in with nothing planned | "Plugged in", or "Waiting for a plan" |
| Away or unplugged | The cable back on the charger |

Below the picture: charge now (two taps), target charge, smart charging on/off and recent charges.

**Charging is E.ON's plan, not a measurement.** The animation runs while a slot or boost is active and the car shows as plugged in.

**Battery level** is E.ON's last reading, shown with its time. It needs an E.ON Next Home release with the Battery Level sensor (newer than 1.6.0); without it the card shows where the last charge ended.

## Install

1. Set up [E.ON Next Home](https://github.com/callumeveratt/ha-eon-next-home) first.
2. In HACS, open **⋮ → Custom repositories**, add `https://github.com/callumeveratt/eon-ev-card` as a **Dashboard**, and download it.
3. Reload the browser, then add the **E.ON Next EV** card to a dashboard.

## Options

All optional.

| Option | Default | What it does |
|---|---|---|
| `device` | found automatically | The vehicle, if you have more than one |
| `name` | the vehicle's name | Card title |
| `body_colour` | `silver` | `silver`, `white`, `black`, `grey`, `blue`, `red`, `green` or a hex colour |
| `soc` | | A live battery level sensor from your car's own integration |
| `controls` | `true` | Show the buttons |
| `history` | `true` | Show recent charges |
| `entities` | found automatically | Override an entity, e.g. `{ boost: switch.my_boost }` |

## Demo

Open `demo/index.html` in a browser to try each state without Home Assistant.
