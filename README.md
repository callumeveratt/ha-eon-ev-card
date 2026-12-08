# E.ON Next EV Card

A Home Assistant dashboard card that draws your car on the drive, plugged into its charger, and animates it from the [E.ON Next Home](https://github.com/callumeveratt/ha-eon-next-home) integration.

> Early version. Unofficial: not affiliated with or endorsed by E.ON or any car maker.

| Charging | Boost |
|---|---|
| ![The card while charging](images/charging.png) | ![The card while boost charging](images/boost.png) |
| **Scheduled** | **Not plugged in** |
| ![The card waiting for a planned slot](images/scheduled.png) | ![The card with the car unplugged](images/unplugged.png) |

## What it shows

| The car is… | The card shows |
|---|---|
| In a planned charging slot | Energy flowing down the cable, battery cells filling, a countdown to the end of the slot |
| Boost charging | The same in amber, faster |
| Waiting for a slot | A countdown and a timeline of the plan |
| Plugged in with nothing planned | "Plugged in", or "Waiting for a plan" |
| Away or unplugged | The cable back on the charger |

Below the picture: battery level, planned energy and cost, charge now (two taps), target charge, smart charging on/off, ready-by time and recent charges.

**Charging is E.ON's plan, not a measurement.** The animation runs while a slot or boost is active and the car shows as plugged in.

**Battery level** is E.ON's last reading, shown with its time. It needs an E.ON Next Home release with the Battery Level sensor (newer than 1.6.0); without it the card shows where the last charge ended.

## Install

Set up [E.ON Next Home](https://github.com/callumeveratt/ha-eon-next-home) first.

[![Open this repository in the Marketplace](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=callumeveratt&repository=ha-eon-ev-card&category=plugin)

Or by hand:

1. Open **Settings → Marketplace** (HACS on Home Assistant before 2026.11).
2. From the **⋮** menu choose **Custom repositories**, and add `https://github.com/callumeveratt/ha-eon-ev-card` as a **Dashboard**.
3. Download it, reload the browser, then add the **E.ON Next EV** card to a dashboard.

```yaml
type: custom:eon-ev-card
```

## Options

All optional. The common ones are in the card editor.

| Option | Default | What it does |
|---|---|---|
| `device` | found automatically | The vehicle, if you have more than one |
| `name` | the vehicle's name | Card title |
| `body_colour` | `silver` | `silver`, `white`, `black`, `grey`, `blue`, `red`, `green` or a hex colour |
| `soc` | | A live battery level sensor from your car's own integration |
| `controls` | `true` | Show the buttons and ready-by time |
| `history` | `true` | Show recent charges |
| `entities` | found automatically | Override an entity, e.g. `{ boost: switch.my_boost }` |

## Demo

Open `demo/index.html` in a browser to try each state without Home Assistant.

## Development

The card is one file with no build step; Node is only needed for the checks CI runs.

```sh
npm ci
npm run lint    # ESLint and Prettier
npm test        # Vitest, with coverage
npm run format  # fix what can be fixed
```

To release, change `EON_CARD_VERSION` in the card, then tag the same version as `vX.Y.Z`.
