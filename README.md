# HA Cards

Custom Home Assistant dashboard cards: a Dreame vacuum, ESPHome cat feeders, a scale-based water fountain, a Litter-Robot, and Home-screen cards for rooms, lights, pets, security, a weather station and a CT energy monitor. Install through the Marketplace (HACS) as a custom **Dashboard** repository. All cards are in one bundle.

Each card takes one `entity` and finds the rest from that entity's device (by translation key, or by the end of the entity id for ESPHome devices).

## Vacuum card

A control card for vacuums from the [Dreame Vacuum](https://github.com/Tasshack/dreame-vacuum) integration.

- What the robot is doing now, from the device's state sensor: "Sweeping and mopping", or at the dock in the middle of a clean "Washing the mop" or "Adding water".
- Live map. Tap a room on the map, or its chip, to select it.
- **Clean N rooms** cleans the selected rooms; with none selected, **Clean all**.
- Pause and resume, dock (asks for a second tap while a clean is running), locate.
- CleanGenius, suction and mode, showing whichever the robot currently allows.

```yaml
type: custom:brinstar-vacuum-card
entity: vacuum.my_robot
name: Robot              # optional
map_entity: camera.my_robot_map  # optional; found from the device by default
```

The map and settings entities are found from the vacuum's device, so `entity` is usually all you need.

## Vacuum status card

Maintenance for the same vacuum, meant to sit beside the vacuum card.

- **Consumables:** level and time left for each brush, filter and sensor. Amber under 20%, red under 10%. **Reset** (after replacing or cleaning a part) needs a second tap.
- **Last clean:** when, how long, and how much area.
- **Dock & tanks:** base, auto-empty, water tanks, dust bag, detergent, hot water and drainage. Anything not in a normal state is highlighted.

```yaml
type: custom:brinstar-vacuum-status-card
entity: vacuum.my_robot
title: Maintenance   # optional
```

## Vacuum compact card

A Dreame vacuum at a glance, for a home screen. Tapping it opens the page with the full vacuum card.

- **Headline:** what it's doing ("Docked", "Cleaning Kitchen", "Paused in Kitchen", "Heading home") or its worst problem (the robot's error, offline, a tank, dust bag or detergent that needs you, or a part under 10%). Battery sits on the right.
- **Icon:** pauses a clean, and sends it home while it's paused or stopped off the dock. Docked, it's just the robot.
- **While it runs:** the run's progress, time and area so far. Problems are listed under the headline.
- **Docked and fine:** the last clean (when, how long, how much), the next scheduled clean and its rooms, and parts between 10% and 20%. The next clean has a day only for every-day and one-off schedules, since the integration doesn't say which weekdays the others use.

Everything besides the vacuum is found on its device, like the status card.

```yaml
type: custom:brinstar-vacuum-compact-card
entity: vacuum.my_robot
name: Robot                          # optional
navigation_path: /dashboard/vacuum   # optional; where tapping it goes
```

## Feeder card

For an ESPHome gravity feeder (built for a Petkit Fresh Element Solo running custom ESPHome firmware) that exposes `sensor.*_last_fed`, `sensor.*_dispensed_food_scoops`, `sensor.*_scoops_since_refill`, `binary_sensor.*_food_low` / `_food_empty` / `_jammed`, `button.*_dispense_food`, `button.*_reset_food_level_refilled`, `number.*_manual_dispense_scoops` and `time.*_meal_N_time` / `number.*_meal_N_scoops`.

- A drawing of the feeder with the **estimated food left** in the hopper window: the scoops dispensed since **I refilled it** was last pressed, taken off `hopper_scoops`, as a percentage. The count comes from `sensor.*_scoops_since_refill`; without that sensor the card adds up the feeds in the recorder's history, which misses any that were already purged. Days left use the last 7 days' rate.
- **Food low** shows when the feeder reports it or when `low_scoops` or fewer are left.
- Status (Food OK / Food low / Out of food / Jammed / Offline), the last feed (and whether it was a scheduled meal or manual), and the next meal.
- Scoops per day for the last week.
- **Feed now** with a scoop count (second tap to confirm), **I refilled it** (second tap), mute.
- The gear opens the settings: four meals (time and scoops; 0 skips a meal), low-food threshold, hourly chime.

```yaml
type: custom:brinstar-feeder-card
entity: sensor.cat_feeder_last_fed   # any entity of the feeder
name: Feeder            # optional
hopper_scoops: 110      # optional, scoops in a full hopper
low_scoops: 25          # optional, "Food low" at this many scoops left
```

## Fountain card

For an ESPHome water fountain with a scale (built for a Petlibro PLWF116 running [petlibro-plwf116-esphome](https://github.com/GoliathLabs/petlibro-plwf116-esphome)): `sensor.*_water_weight`, `binary_sensor.*_water_low` / `_water_empty` / `_pump_running` / `_power_adapter` / `_cat_detected` / `_filter_due`, `switch.*_pump`, `select.*_pump_mode`, `number.*_water_empty_threshold` / `_water_low_threshold`, `sensor.*_filter_days_left`, `button.*_filter_changed`.

- A drawing of the fountain with the water level in the tank, ticks at the low and empty thresholds, and water running over the top while the pump runs.
- Status (Water OK / Water low / Refill now / Offline), litres, and why the pump is or isn't running (off, stopped because the tank is too low, or waiting for a cat on battery). Dry-run protection being off is called out.
- Water level for the last 24 hours, water used per day for the last week (the drop between refills: drinking plus evaporation), visits today from the radar.
- Pump on/off, **New filter** (second tap). The gear opens pump mode, boost, radar run time, dry-run protection (turning it off needs a second tap), thresholds and filter life.

```yaml
type: custom:brinstar-fountain-card
entity: sensor.cat_fountain_water_weight
name: Fountain          # optional
capacity_grams: 3000    # optional, water in a full tank
```

## Litter card

For a Litter-Robot from the core Litter-Robot integration.

- A drawing of the robot with the litter level in the globe and the waste drawer level, and the status light.
- Status (Ready / Cycling / Cat inside / Drawer almost full / Drawer full / a named fault / Offline), last cycle, litter and drawer levels, laser sensor and LitterHopper warnings.
- Each cat's daily average weight and visits per cat per day, telling the cats apart by weight.
- **Clean now** (second tap). The gear opens cycle wait time, globe light and brightness, panel brightness, night light, panel lockout and reset (second tap).

```yaml
type: custom:brinstar-litter-card
entity: vacuum.litter_robot_litter_box
name: Litter box                           # optional
last_cycle: input_datetime.last_cycle      # optional; defaults to the vacuum's last change
cats:                                      # optional, lightest first; no max_lb on the heaviest
  - { name: Cat 1, max_lb: 9 }
  - { name: Cat 2, max_lb: 12.5 }
  - { name: Cat 3 }
```

## Room card

One room at a glance, sized for a two-column grid on a phone.

- The room's icon is its one action: it toggles the main light and glows while it's on.
- Temperature, humidity and how many of the room's lights are on.
- What Frigate sees right now (person, cat or dog) from any of the room's cameras. Nothing shows when nothing is there.
- The air, when the room has the sensors: "Air good", or the worst reading in amber or red. PM2.5 uses the 2024 EPA AQI breakpoints and VOC the Sensirion index. An `air_quality` level (1–4, or Good, Fair, Poor, Very poor, as a Winix purifier reports it) reads "Air fair" or "Air poor"; with `air_quality_while` it counts only while that purifier is on, since an off purifier keeps its last level.
- Anywhere else on the card opens `navigation_path`.

```yaml
type: custom:brinstar-room-card
name: Kitchen
icon: mdi:fridge-outline
light: light.kitchen                 # the one action
lights: [light.kitchen, light.dining]  # optional, for "2 on"
temperature: sensor.kitchen_temperature  # optional
humidity: sensor.kitchen_humidity        # optional
pm25: sensor.kitchen_pm25                # optional
voc: sensor.kitchen_voc_index            # optional
air_quality: sensor.purifier_air_quality # optional, a 1–4 level
air_quality_while: fan.purifier          # optional, the purifier that reports it
frigate: [kitchen]                       # optional, Frigate camera names
navigation_path: /dashboard-home/kitchen # optional
```

## Pets card

The litter box, feeders and fountain on one card, problems first. Each row has the device's drawing, its status and one fact: the drawer level, how full the feeder is, when it fed and the next meal, or the water left and the pump. It has no buttons; it opens `navigation_path`, where the full cards live.

```yaml
type: custom:brinstar-pets-card
litter: vacuum.litter_robot_litter_box   # optional
feeders:                                 # optional, any entity of each feeder
  - { entity: sensor.feeder_1_last_fed, name: Feeder 1 }
hopper_scoops: 110                       # optional
low_scoops: 25                           # optional
fountain: sensor.cat_fountain_water_weight  # optional
capacity_grams: 3000                     # optional
navigation_path: /dashboard-home/pets    # optional
```

## Lights card

The lights that are on, and the favourites that aren't.

- **Headline:** "2 lights on" or "All lights off". **All off** switches off every light on the card, plus any `all_off_extra` entities, in one tap.
- **Each light that's on:** its area's icon and name. Tap it to turn it off. They sit in two columns; a dimmer spans both, with a brightness slider and a switch. With `dimmer: hold` a dimmer takes one column and has neither: tap it to turn it off, or hold it and drag sideways, and its background shows the level. A quick swipe still scrolls the page.
- **Turn on:** favourites that are off, as one-tap buttons with their area's icon.

```yaml
type: custom:brinstar-lights-card
lights:                                  # every light, in the order to list them
  - { entity: light.living_room, name: Living Room, icon: mdi:sofa }
  - { entity: light.kitchen, name: Kitchen, icon: mdi:fridge-outline }
favourites: [light.living_room, light.kitchen]   # optional
all_off_extra: [switch.display_lights]           # optional
dimmer: hold                             # optional: slider (default) or hold
```

## Security card

The alarm, the locks, garage doors and every door and window on one card.

- **Headline:** "All secure", or the worst problem and how many more there are (triggered, unlocked or jammed, open, offline, open doors and windows). With `name` set, the name leads and the verdict sits beside it.
- **Alarm:** its state and how long it's been that way. Disarmed offers **Arm home** and **Arm away**; armed offers **Disarm**.
- **Each lock and garage door:** its state and how long, and only its next action.
- **Taps:** the safe direction (lock, close, arm home) takes one tap. Unlock, open, arm away and disarm take a second tap within 4 seconds; the button reads "Tap again to unlock" in between.
- **Offline:** an offline device is a problem, never secure. A garage door can name a door sensor to report while its opener is offline ("Offline · exterior door closed").
- **Doors and windows:** one line, "All 16 doors and windows closed", or the open ones by name.

```yaml
type: custom:brinstar-security-card
name: Security                           # optional; without it the verdict is the headline
alarm: alarm_control_panel.home          # optional
locks:                                   # optional
  - { entity: lock.front_door, name: Front door }
covers:                                  # optional, garage doors
  - { entity: cover.garage_door, name: Garage door, fallback: binary_sensor.garage_side_door, fallback_name: side door }
contacts:                                # optional, every door and window
  - { entity: binary_sensor.patio_door, name: Patio door }
```

## Climate card

A thermostat and the fans on one card.

- **Headline:** what it's doing now ("Cooling to 75°", "Heating to 68°"), or when it will start ("Idle · cools above 75°", "Idle · keeps 68–75°"). While it runs, the `power` sensors' total shows beside it. The icon is teal while cooling and amber while heating.
- **Now:** the inside temperature and humidity from the thermostat, and the `outside` temperature.
- **Target:** − and + step by the thermostat's `target_temp_step` (1° in °F, 0.5° in °C), within its range. Taps collect for a moment and go out as one `climate.set_temperature`. In heat/cool there's a stepper for each end, and the range can't cross itself.
- **Mode:** Off · Cool · Heat · Auto (heat/cool), from the thermostat's modes.
- **Fans:** each fan with its room's temperature and **Off · Low · Med · High** buttons, from the fan's `percentage_step`. A fan without speeds gets Off · On. The icon spins while the fan is on, faster at higher speeds, and holds still with reduced motion.
- **Show details:** the last 24 hours (inside temperature, the target and when it cooled or heated, from the thermostat's history) and **Circulate fan** and **Eco** switches when the thermostat has them.

```yaml
type: custom:brinstar-climate-card
entity: climate.thermostat
outside: sensor.outdoor_temperature        # optional
power: [sensor.ac_power, sensor.furnace_power]   # optional
fans:                                      # optional
  - { entity: fan.living_room, name: Living Room, temperature: sensor.living_room_temperature }
  - { entity: fan.bedroom, name: Bedroom, temperature: sensor.bedroom_temperature }
expanded: false                            # optional; start with the details open
```

## Weather card

Conditions from your own weather station, with a forecast entity for the condition and the hours ahead. It starts folded: the condition, temperature, feels-like and today's high, low and chance of rain. **Show details** opens the rest, and the history and hourly forecast load only then.

- Temperature and feels-like, with today's high, low and chance of rain.
- Humidity, wind (speed, direction arrow, gust and today's max gust), rain today and this week, pressure and whether it's rising or falling over 3 hours, UV and sunlight, dew point.
- The last 24 hours of temperature with rain per hour underneath, from long-term statistics.
- The next six hours from `weather.get_forecasts`.

`entity` is the station's outdoor temperature. The other readings are found on the same device by the end of their entity ids: `feelslike`, `humidity`, `dewpoint`, `windspeed`, `windgust`, `maxdailygust`, `winddir`, `dailyrain`, `weeklyrain`, `baromrel`, `uv`, `solarradiation`. Readings the station doesn't have show as a dash.

```yaml
type: custom:brinstar-weather-card
entity: sensor.station_temp
weather: weather.home                    # optional, condition and forecast
navigation_path: /dashboard-weather      # optional
expanded: false                          # optional, start with the details open
```

## Energy card

Whole-house power from a CT energy monitor such as a CircuitSetup meter on ESPHome. It starts folded: watts, amps and volts now and energy and cost today, plus a warning line if a leg passes 80% of the main breaker. **Show details** opens the rest, and the 24-hour chart loads only then.

- Watts, amps and volts now; energy and cost so far today.
- Each leg's current against the main breaker; amber from 80% and red from 95%.
- The last 24 hours of power (5-minute statistics) and its peak.
- The circuits using it now, largest first, then "Rest of the house": what the main clamps see that no circuit clamp does.

```yaml
type: custom:brinstar-energy-card
power: sensor.main_watts
current: sensor.main_amps                # optional
voltage: sensor.voltage                  # optional
energy_today: sensor.main_kwh_today      # optional, resets at midnight
cost_today: sensor.main_cost_today       # optional
max_current: 150                         # optional, main breaker size
legs:                                    # optional
  - { name: Leg A, current: sensor.main_a_amps }
  - { name: Leg B, current: sensor.main_b_amps }
circuits:                                # optional
  - { name: Kitchen, power: sensor.kitchen_watts }
  - { name: Dryer, power: sensor.dryer_watts }
top: 6                                   # optional, circuits listed before the rest fold into one row
navigation_path: /energy                 # optional
expanded: false                          # optional, start with the details open
```

## Credit cards card

Credit card payments from a `credit_cards` custom integration, installed separately. It makes one `date` sensor per card (state: the current due date; attributes `status`, `days_until`, `due_day`, `autopay`, `amount_due`, `payment_url`, `paid_on`, `card_id`), provides the `credit_cards.*` services the card calls, and sends the phone reminders. The card finds every card the integration made, so its config needs nothing else.

- The most urgent card up top: overdue in red, due today or within 3 days in amber, otherwise the next one due or "All paid".
- Each card, earliest due date first: when it's due, the amount if one is set, and a one-tap **Paid**. On the day it was marked paid it shows **Undo** instead. A card with a payment link opens it in a new tab.
- **Manage cards** adds, edits and removes cards (name, due day, amount due, payment link, autopay). Delete takes a second tap. Card numbers are never asked for or stored.
- **Bank-linked cards** (when the integration syncs a card from its bank; attributes `bank`, `bank_status`, `awaiting_bank`): Manage shows the bank's name, and the due day and amount are locked ("Set by …") because the bank sets them. A Paid tap the bank hasn't seen yet reads "waiting on bank". A bank that needs signing in again adds "Re-link … in Settings" under the card.

```yaml
type: custom:brinstar-credit-cards-card
title: Credit cards                      # optional
```

## Laundry card

Washer and dryer state from a "running" entity per machine: a smart plug's binary sensor, or a helper turned on and off from a power reading. Each machine can add its power sensor and an LG ThinQ appliance sensor (`smartthinq_sensors`).

- The headline is the most notable state: an LG error, a washer waiting to be unloaded, a run ("Washer · 23 min left", or "Washer running · 42 min" without LG), a finished run ("Dryer done 12 min ago"), or "Both idle".
- Each machine says Running and for how long, with its watts. When LG reports a cycle, it adds the course and phase, the time left and a progress meter. When the machine runs but LG reports nothing (e.g. offline in ThinQ), it says so.
- After a run, "Done … ago" lasts `done_hours` (4 by default). With an LG washer that has updated since the run ended and reports its door shut, it says "Waiting to be unloaded" until the door opens.
- Run times come from the recorder's history of the running entity, skipping `unavailable` blips, so an HA restart doesn't reset them. Tapping a machine opens its LG entity, or its running entity.
- A machine can instead give its own `status` sensor, with the rest in separate entities (e.g. an LG appliance on a local MQTT bridge). It runs while the status is in `running_states`, shows Paused in amber for `paused_states`, says "Waiting to be unloaded" for as long as it's in `finished_states` (no time limit), and reports an error from `error` (on) with `error_message`, or a status in `error_states`. `remaining` and `total` are minutes.

```yaml
type: custom:brinstar-laundry-card
title: Laundry                           # optional
done_hours: 4                            # optional
machines:
  - name: Washer
    icon: mdi:washing-machine
    running: binary_sensor.washer_running
    power: sensor.washer_power           # optional
    appliance: sensor.washer             # optional, LG ThinQ
  - name: Dryer                            # through a status sensor and separate entities
    icon: mdi:tumble-dryer
    status: sensor.dryer_status
    running_states: [Drying, Cooling, Paused] # default adds Washing, Rinsing, Spinning, Running
    finished_states: [End, Wrinkle care]      # the default
    paused_states: [Paused]                   # the default
    error_states: [Error]                     # the default
    course: sensor.dryer_course
    downloaded_course: sensor.dryer_downloaded_course # optional: named instead of "Downloaded"
    remaining: sensor.dryer_remaining_time    # minutes
    total: sensor.dryer_initial_time_estimate # minutes
    error: binary_sensor.dryer_error
    error_message: sensor.dryer_error_message
    power: sensor.dryer_power
```

## Fridge card

A fridge at a glance, built for an LG fridge on a local MQTT bridge, with the power from its smart plug. It only shows; tapping a part opens its entity (the card itself opens the door sensor).

- The headline goes: no power (ember, from `problem`), then an open door ("Door open", amber from 2 minutes, ember from 5), then a filter to replace ("Replace both filters", "Water filter at 7%"), then "Door closed". The watts sit at the right.
- The fridge and freezer share one panel, like the fridge's own: each set temperature (marked "set": LG reports what they're set to, not a reading), with the water dispensed today under the fridge and Ice Plus under the freezer.
- Filters: life left as a meter; amber "replace soon" at 10% or less, and "Replace" at 0.
- Water today is how much the `water` counter went up since midnight, from the recorder; a drop counts as the counter starting again.

```yaml
type: custom:brinstar-fridge-card
title: Fridge                              # optional
door: binary_sensor.fridge_door            # on while any door is open
fridge: number.fridge_temperature          # optional, set point
freezer: number.freezer_temperature        # optional, set point
ice_plus: switch.fridge_ice_plus           # optional
water: sensor.fridge_water_dispensed       # optional, a running total
water_filter: sensor.fridge_water_filter   # optional, percent left
air_filter: sensor.fridge_fresh_air_filter # optional, percent left
power: sensor.fridge_plug_power            # optional
problem: binary_sensor.fridge_problem      # optional, on when it has no power
```

## Purifier card

One air purifier, built for Winix. The Winix cloud integration folds PlasmaWave into the presets ("Auto", "Auto (PlasmaWave off)", "Manual", "Manual (PlasmaWave off)", "Sleep"). A Winix C545 on ESPHome ([esphome-winix-c545](https://github.com/mill1000/esphome-winix-c545)) has the presets Auto and Sleep and PlasmaWave as its own switch: set `plasmawave` to that switch. Other purifier fans with Auto or Sleep presets and speeds work too, without the PlasmaWave switch. A fan with speeds only and no presets shows only the speeds, and the line under its name gives its speed.

- The icon is the power switch. Turning on goes back to the preset it was in (`fan.turn_on` with that preset), since a plain turn-on on the Winix cloud integration always picks Auto. While it's off, Auto and Sleep also turn it on through `fan.turn_on`, because a preset call alone leaves an ESPHome Winix off.
- One row of Auto, Sleep and each speed (Low, Med, High, Turbo on a four-speed purifier); a speed puts it in manual. In Auto and Sleep the purifier picks its own speed, which it doesn't report.
- PlasmaWave switches on and off while it runs in Auto or at a set speed. Sleep doesn't report it. With `plasmawave`, it comes from the switch and works in every mode, Sleep included.
- The air quality while it runs: "Air good" muted, "Air fair" amber, "Air poor" or "Air very poor" ember, with its step on the 1–4 scale. It's hidden while off, because an off purifier keeps reporting its last level.
- Filter life as a meter; amber "replace soon" at 10% or less, and "Replace" at 0.
- Offline greys out the controls. Anywhere else on the card opens the purifier's dialog.

```yaml
type: custom:brinstar-purifier-card
entity: fan.living_room_purifier
name: Air purifier                              # optional, defaults to its friendly name
air_quality: sensor.living_room_air_quality     # optional, 1–4 or Good/Fair/Poor/Very poor
filter: sensor.living_room_purifier_filter_life # optional, percent left
speed_names: [Sleep, Low, High]                 # optional, names for the speeds, slowest first
plasmawave: switch.living_room_plasmawave       # optional, PlasmaWave's own switch (ESPHome Winix)
```

## Presence card

What Frigate sees on every camera. The headline says how many cameras see a person, cat or dog now, with one chip per camera and its counts. When nothing is seen it says "All quiet" and what was seen last. A camera with no reading is named, so "All quiet" always means every camera was read. **Show details** opens a timeline of the last hours for each camera that saw something; the history is only read then. A chip or a row opens the camera's `path`.

It uses Frigate's `binary_sensor.<camera>_<object>_occupancy` and `sensor.<camera>_<object>_count` for `person`, `cat` and `dog`.

```yaml
type: custom:brinstar-presence-card
title: Presence            # optional
hours: 3                   # timeline length, optional
expanded: false            # start with the details open, optional
cameras:
  - camera: front_door     # the camera's name in Frigate's entities
    name: Front door
    path: /my-dashboard/front-door   # optional
```

## Purifiers card

Every air purifier on one card, in the style of the climate card's fans. The purifiers work as on the [Purifier card](#purifier-card); PlasmaWave stays on that card.

- The headline puts what needs you first: poor air, a filter to replace or running low, then a purifier that's offline. When all is well it says how many run.
- A row for each purifier: its filter life with a meter (amber at 10% or less, "Replace filter" at 0), and its air quality while it runs.
- Off, then its modes and speeds. Up to four buttons sit beside the name; a purifier with more gets them on a line of their own.
- Tapping the name opens the purifier's dialog.

```yaml
type: custom:brinstar-purifiers-card
title: Air purifiers                              # optional
purifiers:
  - entity: fan.living_room_purifier
    name: Living Room                             # optional, defaults to its friendly name
    filter: sensor.living_room_purifier_filter_life   # optional, percent left
    air_quality: sensor.living_room_air_quality   # optional, 1–4 or Good/Fair/Poor/Very poor
  - entity: fan.office_purifier
    speed_names: [Sleep, Low, High]               # optional, names for the speeds, slowest first
```

## Kiln card

A Skutt kiln from the [skutt-kiln-mqtt](https://github.com/bohregard/skutt-kiln-mqtt) forwarder (MQTT discovery). Set only the `status` sensor. The card finds the other entities on the same device by their keys (`<slug>_temperature`, `<slug>_step`, `binary_sensor.<slug>_firing` and so on).

- The headline tells the state: firing with the step and the estimated time left (amber), done and cooling (sage), on and idle, off with the last firing (muted), lost contact during a firing (amber, with the last temperature and step from the recorder), the kiln's error, or the forwarder is down (ember).
- Off is not a fault: the kiln stops its uploads when it is turned off. The card then shows only the headline and the last firing.
- The temperature, the set point and the target of the current step.
- A chart of the temperature since the firing started, against the program's target curve (dashed), with a marker at the current time. The chart of the last firing stays for 24 hours after it ended.
- Firing time, time left (an estimate), estimated end, cost, peak and the circuit's power while it fires; after the firing, when it ended, how long it took, the cost and the peak.
- The program's steps in a table that opens and closes, with the current step marked.
- The firing number and the time of the last upload.

```yaml
type: custom:brinstar-kiln-card
entity: sensor.calcifer_status   # the forwarder's status sensor
title: Kiln                      # optional
power: sensor.shed_kiln_power    # optional, watts
```

## Development

```sh
npm install
npm test         # vitest
npm run build    # dist/brinstar-cards.js
```

`dev/harness.html` renders every card in its main states from a fixture recorded from a real Home Assistant (`dev/fixture.json`, git-ignored). The room, pets, weather and energy suites also need `dev/fixture-home.json` (git-ignored), which carries that house's card configs alongside its states, registry entries and replies. Serve the repo root (`python3 -m http.server`) and open `/dev/harness.html?theme=light&w=358`, or add `&only=rooms` (or `pets`, `weather`, `energy`, `kiln`) for one suite. The kiln suite uses made-up entities, so it needs only `dev/fixture.json`.

Tagging `vX.Y.Z` builds the bundle and attaches it to a GitHub release, which the Marketplace installs.
