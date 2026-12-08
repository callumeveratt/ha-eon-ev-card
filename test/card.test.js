import { readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const NOW = new Date("2026-03-10T22:00:00Z");
const at = (mins) => new Date(NOW.getTime() + mins * 60000).toISOString();
const S = (state, name, attributes = {}) => ({
  state,
  attributes: { friendly_name: `Demo EV ${name}`, ...attributes },
});
const slot = (from, to, kwh = 10) => ({ start: at(from), end: at(to), energy_kwh: kwh });
const sessions = [44, 36, 38].map((kwh, i) => ({ end: at(-1440 * (i + 1)), energy_kwh: kwh }));

function makeStates({
  state = "smart_control_capable",
  slots = [],
  boost = "off",
  online = "on",
  smart = "on",
  soc = "52",
  noPlan = "off",
  late = 0,
  link = "off",
  cost = "1.50",
} = {}) {
  return {
    "binary_sensor.demo_charger_online": S(online, "Charger Online"),
    "binary_sensor.demo_smart_charge_no_plan": S(noPlan, "Smart Charge No Plan"),
    "binary_sensor.demo_smart_charge_plan_late": S(late ? "on" : "off", "Smart Charge Plan Late", {
      minutes_late: late,
    }),
    "binary_sensor.demo_vehicle_link_problem": S(link, "Vehicle Link Problem"),
    "sensor.demo_smart_charge_state": S(state, "Smart Charge State"),
    "sensor.demo_smart_charge_window_start": S("unknown", "Smart Charge Window Start", { slots }),
    "sensor.demo_smart_charge_planned_cost": S(cost, "Smart Charge Planned Cost"),
    "sensor.demo_last_charging_session": S("44", "Last Charging Session", { recent_sessions: sessions }),
    "sensor.demo_vehicle": S("Demo EV", "Vehicle"),
    "sensor.demo_battery_level": S(soc, "Battery Level", { reading_at: at(-5) }),
    "switch.demo_boost_charge": S(boost, "Boost Charge"),
    "switch.demo_smart_charging": S(smart, "Smart Charging"),
    "number.demo_target_charge": S("80", "Target Charge", { step: 5 }),
    "time.demo_ready_by": S("07:00:00", "Ready By"),
  };
}

const makeHass = (states, callService = vi.fn()) => ({
  states,
  entities: Object.fromEntries(
    Object.keys(states).map((id) => [id, { entity_id: id, platform: "eon_next_home" }]),
  ),
  callService,
});

function mount(states = makeStates(), config = {}, callService = vi.fn()) {
  const card = document.createElement("eon-ev-card");
  card.setConfig(config);
  card.hass = makeHass(states, callService);
  document.body.append(card);
  const $ = (sel) => card.shadowRoot.querySelector(sel);
  return { card, $, text: (sel) => $(sel).textContent, callService };
}

beforeAll(async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  await import("../ha-eon-ev-card.js");
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("status", () => {
  it.each([
    ["charging", { slots: [slot(-30, 30)] }, "Charging"],
    ["boost", { boost: "on" }, "Boost"],
    ["scheduled", { slots: [slot(60, 120)] }, "Scheduled"],
    ["plugged", {}, "Plugged in"],
    ["away", { state: "smart_control_not_available" }, "Not plugged in"],
    ["paused", { state: "smart_control_off" }, "Smart charging off"],
    ["offline", { online: "off", boost: "on" }, "Charger offline"],
  ])("shows %s", (mode, options, chip) => {
    const { $, text } = mount(makeStates(options));
    expect(text(".chip")).toBe(chip);
    expect($("ha-card").classList.contains(mode)).toBe(true);
  });

  it("says when it is waiting for a plan", () => {
    expect(mount(makeStates({ noPlan: "on" })).text(".status")).toBe("Waiting for a plan");
  });

  it("warns about a late plan and a lost vehicle link", () => {
    const { text } = mount(makeStates({ late: 35, link: "on" }));
    expect(text(".warn")).toContain("lost its link");
    expect(text(".warn")).toContain("35 min after");
  });

  it("asks for setup when there is no vehicle", () => {
    expect(mount({}).text(".status")).toBe("No vehicle found");
  });
});

describe("figures", () => {
  it("shows the battery level, planned energy and planned cost", () => {
    const { text } = mount(makeStates({ slots: [slot(60, 120, 11), slot(180, 200, 2.5)] }));
    expect(text(".soc")).toBe("52%");
    expect(text(".kwh")).toBe("13.5 kWh");
    expect(text(".cost")).toBe("£1.50");
  });

  it("shows the last charge when nothing is planned", () => {
    const { text } = mount();
    expect(text(".kwh")).toBe("44.0 kWh");
    expect(text(".cost-note")).toBe("nothing planned");
  });

  it("never invents a battery level", () => {
    const { text } = mount(makeStates({ soc: "unknown" }));
    expect(text(".soc")).toBe("–");
    expect(text(".soc-note")).toBe("battery level unknown");
  });

  it("prefers a battery sensor chosen in the config", () => {
    const states = { ...makeStates(), "sensor.car_battery": S("71", "Car battery") };
    expect(mount(states, { soc: "sensor.car_battery" }).text(".soc")).toBe("71%");
  });

  it("falls back to charger power without a planned cost sensor", () => {
    const states = makeStates();
    delete states["sensor.demo_smart_charge_planned_cost"];
    states["sensor.demo_charger_max_power"] = S("7.4", "Charger Max Power");
    expect(mount(states).text(".cost")).toBe("7.4 kW");
  });

  it("counts down to the next slot and updates when it starts", () => {
    const { text } = mount(makeStates({ slots: [slot(1, 60)] }));
    expect(text(".glass b")).toBe("0:01:00");
    vi.advanceTimersByTime(61_000);
    expect(text(".chip")).toBe("Charging");
  });
});

describe("controls", () => {
  it("needs two taps to start a boost", () => {
    const { $, text, callService } = mount();
    $(".boost-btn").click();
    expect(text(".boost-btn")).toBe("Tap to confirm");
    expect(callService).not.toHaveBeenCalled();
    $(".boost-btn").click();
    expect(callService).toHaveBeenCalledWith("switch", "toggle", { entity_id: "switch.demo_boost_charge" });
  });

  it("drops the boost confirmation after four seconds", () => {
    const { $, text } = mount();
    $(".boost-btn").click();
    vi.advanceTimersByTime(4000);
    expect(text(".boost-btn")).toBe("Charge now");
  });

  it("toggles smart charging", () => {
    const { $, callService } = mount();
    $(".smart-btn").click();
    expect(callService).toHaveBeenCalledWith("switch", "toggle", { entity_id: "switch.demo_smart_charging" });
  });

  it("sends the target once, after the taps stop", async () => {
    const { $, callService } = mount();
    $(".up").click();
    $(".up").click();
    $(".down").click();
    await vi.advanceTimersByTimeAsync(1200);
    expect(callService).toHaveBeenCalledTimes(1);
    expect(callService).toHaveBeenCalledWith("number", "set_value", {
      entity_id: "number.demo_target_charge",
      value: 85,
    });
  });

  it("sends the ready-by time once the picker settles", async () => {
    const { $, callService } = mount();
    const input = $(".ready-input");
    for (const value of ["08:00", "08:30"]) {
      input.value = value;
      input.dispatchEvent(new Event("change"));
    }
    await vi.advanceTimersByTimeAsync(2000);
    expect(callService).toHaveBeenCalledTimes(1);
    expect(callService).toHaveBeenCalledWith("time", "set_value", {
      entity_id: "time.demo_ready_by",
      time: "08:30:00",
    });
  });

  it("does not resend an unchanged ready-by time", async () => {
    const { $, callService } = mount();
    $(".ready-input").dispatchEvent(new Event("change"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(callService).not.toHaveBeenCalled();
  });

  it("can be hidden", () => {
    const { $ } = mount(makeStates(), { controls: false });
    expect($(".controls").classList.contains("hidden")).toBe(true);
    expect($(".ready-row").classList.contains("hidden")).toBe(true);
  });

  it("opens more info for the charge state", () => {
    const { card, $ } = mount();
    const seen = vi.fn();
    card.addEventListener("hass-more-info", (e) => seen(e.detail.entityId));
    $(".status").click();
    expect(seen).toHaveBeenCalledWith("sensor.demo_smart_charge_state");
  });
});

describe("Home Assistant card API", () => {
  it("registers with the card picker and offers an editor", () => {
    const Card = customElements.get("eon-ev-card");
    expect(window.customCards.map((c) => c.type)).toContain("eon-ev-card");
    expect(Card.getStubConfig()).toEqual({});
    const form = Card.getConfigForm();
    expect(form.schema.map((s) => form.computeLabel(s))).not.toContain(undefined);
    const { card } = mount();
    expect(card.getCardSize()).toBeGreaterThan(0);
    expect(card.getGridOptions().columns).toBe(12);
  });
});

describe("release files", () => {
  const read = (path) => readFileSync(path, "utf8");
  const version = read("ha-eon-ev-card.js").match(/EON_CARD_VERSION = "([^"]+)"/)[1];

  it("points the Marketplace at the card file", () => {
    expect(JSON.parse(read("hacs.json")).filename).toBe("ha-eon-ev-card.js");
  });

  it.runIf(process.env.GITHUB_REF_TYPE === "tag")("is tagged with the card's version", () => {
    expect(process.env.GITHUB_REF_NAME).toBe(`v${version}`);
  });
});
