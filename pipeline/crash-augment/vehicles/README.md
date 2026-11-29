# vehicles

Adds a clean make, a clean model, a vehicle class, an estimated curb weight, an estimated height and an estimated front-end height to every row of DataSF's crash parties table ([8gtc-pjc6](https://data.sfgov.org/d/8gtc-pjc6)) and victims table ([nwes-mmgh](https://data.sfgov.org/d/nwes-mmgh)), and rolls the heaviest vehicle up to each crash in [ubvf-ztfx](https://data.sfgov.org/d/ubvf-ztfx). Names, weights and heights come from NHTSA's [vPIC API](https://vpic.nhtsa.dot.gov/api/).

    python3 pipeline/crash-augment/vehicles/vehicle-fields.py --update   # bring the held DataSF tables up to date, rebuild, check
    python3 pipeline/crash-augment/vehicles/vehicle-fields.py            # rebuild from the held tables
    python3 pipeline/crash-augment/vehicles/vehicle_checks.py            # run the checks on the last build
    python3 pipeline/crash-augment/vehicles/tests/vehicle-fields-test.py # tests, with a stub vPIC and no network

Standard library only. It runs as part of [`../crash-augment.py`](../crash-augment.py), daily with the scheduled refresh; the DataSF tables come from the held copy [`../crash_tables.py`](../crash_tables.py) keeps, which reads only the rows that moved.

## Why the field needs reading

The tables have one `vehicle_make` field and no model field. Before 2018 it mostly holds a make, often as a four-letter NCIC code (`TOYT`, `MERZ`). Since 2018 it usually holds the officer's make, model and colour in free text, such as `Toyota/Highlander/Silver`, `HONDA CIVIC/WH` or `TOYT/PRUIS/GRY`. The parties table holds 140,843 rows and 29,865 distinct spellings, which read down to 12,648 once colours and separators are set aside. [DataSF 8gtc-pjc6 — queried 2026-11-25]

## Files

| File | What it is | Tracked |
| --- | --- | --- |
| `vehicle-fields.py` | The build: reads the three held tables, parses every string, finds weights, writes the outputs, runs the checks | yes |
| `vehicle_parse.py` | Reads a raw string as a make and a model. Its docstring gives every rule, in order | yes |
| `vehicle_weight.py` | Assigns Transport Canada trims to models and averages their curb weights, and the same for heights and front ends | yes |
| `vehicle_class.py` | Sorts a row into a vehicle class and gives the types Transport Canada does not measure a typical weight | yes |
| `vehicle-classes.csv` | Construction and scooter makes, scooter and moped models, and truck models with their GVWR class and the page it was read from | yes |
| `type-typical-weights.csv` | The typical curb weight of each motorcycle type and GVWR class, with its sources | yes |
| `vehicle_vpic.py` | The vPIC client, with an on-disk cache so a rerun makes no network call. Weights and heights come from the same cached answer | yes |
| `vehicle_checks.py` | The quality checks that must pass before a build replaces the last one | yes |
| `make-aliases.csv` | NCIC make codes and misspellings seen in the data, each to a vPIC make | yes |
| `bicycle-brands.csv` | Bicycle, e-bike, e-scooter, shared-fleet and moped brands that vPIC does not list, each with its kind and the spellings seen in the data. A spelling one edit from an alias of five letters or more reads as that brand when no other is as close; `GT` and `DIAMOND` count only on a Bicycle body type. A non-motor row's `vehicle_make_clean` is the brand; an e-bike or e-scooter brand on a moped row is that e-bike or e-scooter; a moped brand (`PUCH`) is a moped whatever the body type | yes |
| `model-aliases.csv` | Model names officers use that vPIC spells otherwise (`MIATA` is the MX-5, `TESLA/Y` the Model Y). A `parent` column lets a sub-model's trims count for its parent too (a Ram 1500 is also a Ram) | yes |
| `golden.csv` | Raw strings read by hand, with the make and model each must come out as | yes |
| `make-model-lookup.csv` | Every distinct string as the parser keys it, the make and model it reads, how, and how many rows carry it. The file to review | yes, generated |
| `body-type-averages.json` | The body-type fallback weights and heights and how many rows each averages | yes, generated |
| `match-summary.json` | Rows and distinct strings by match method | yes, generated |
| `.cache/crash-augment/vehicles/*.csv` | The augmented tables: `parties-vehicles.csv`, `victims-vehicles.csv`, `crashes-vehicles.csv` | no |
| `.cache/crash-augment/vpic/` | One JSON file per vPIC answer | no |

## Columns

Parties and victims rows keep their `unique_id`, `case_id_pkey` and `party_number_ckey` (victims also `victim_id`), so they join back to the DataSF tables one to one. A victim's columns describe the vehicle the victim was in or on.

| Column | Holds |
| --- | --- |
| `vehicle_make_clean` | vPIC's make name: `TOYOTA`, `MERCEDES-BENZ`. Empty when the string names no make vPIC lists, and for pedestrians, bicyclists and non-motor body types |
| `vehicle_model_clean` | vPIC's model name: `Highlander`, `F-150`, `Model 3`. Mercedes and Lexus codes read to their family (`C300` is `C-Class`, `RX350` is `RX`) |
| `estimated_vehicle_weight_lb` | Curb weight in pounds: empty, with fluids, no people or cargo |
| `vehicle_match_method` | How the weight was found (below) |
| `vehicle_match_reason` | Why a row fell back or has no weight |
| `vehicle_body_type_clean` | `stwd_vehicle_type` with its typos folded (`Passenge Car` is `Passenger Car`) |
| `estimated_vehicle_height_in` | Overall height in inches, to a tenth: Transport Canada's `OH` |
| `vehicle_height_match_method` | How the height was found, by the same methods as the weight (below) |
| `vehicle_class` | `light vehicle`, `full-size van`, `motorcycle or scooter`, `medium truck (3-6)`, `heavy truck (7-8)`, `bus`, `construction or heavy equipment`, `bicycle`, `e-bike` or `e-scooter or board`. Empty when nothing in the row says which |
| `vehicle_gvwr_class` | The truck's gross vehicle weight rating class, 3 to 8. Empty for anything but a truck |
| `estimated_front_end_height_in` | Front-end height in inches, to a tenth: overall height `OH` less the side glass height `C` less 6 cm, the measure in [Tyndall (2024)](https://uhero.hawaii.edu/wp-content/uploads/2024/01/UHEROwp2401.pdf), later published in *Economics of Transportation* 37 (2024). We use his formula as he gives it |
| `vehicle_front_end_match_method` | How the front-end height was found, by the same methods as the height |

The crash rollup has `motor_vehicle_parties` (moving motor vehicles only), `parked_vehicle_parties`, `vehicles_with_weight`, and the weight, make, model, height and front-end height (`heaviest_vehicle_front_end_height_in`) of the heaviest moving vehicle with a weight. The heights are that vehicle's, not the tallest vehicle's. Parked cars are counted apart so a parked car's weight is never credited to a crash it did not drive into.

The heaviest vehicle is the heaviest one with a weight. In 3,731 crashes another moving vehicle has none (often a bus), so the vehicle named may not be the heaviest that was there; compare `vehicles_with_weight` with `motor_vehicle_parties` before reading it as such.

## Match methods

| Method | Weight |
| --- | --- |
| `exact_make_model_year` | Mean curb weight of the model's trims in its model year, from vPIC's [GetCanadianVehicleSpecifications](https://vpic.nhtsa.dot.gov/api/vehicles/GetCanadianVehicleSpecifications/?Year=2020&Make=Toyota&units=US&format=json). Every trim counts once, since nothing public says how many of each were sold |
| `model_10yr_avg` | The model with no usable year: the mean over the ten model years ending at the crash year. When the year is given but has no trims, the ten model years around it |
| `type_typical` | A motorcycle, scooter, moped, full-size van or medium or heavy truck with no model weight: the typical curb weight of its type (`type-typical-weights.csv`, below) |
| `body_type_avg` | No model weight: the mean of every exact weight among parties rows of the same light body type (`body-type-averages.json`). The body type is the one the text names where it names one (`CHEVROLET/PK` takes the pickup average on a Passenger Car row), or Minivan for a minivan model (a 1990s `DODGE/CARAVAN`), else the officer's |
| `unmatched` | No weight, with the reason |
| `not_applicable` | Pedestrians, bicyclists and non-motor body types |

The height takes the same steps from the same trims: the model's trims in its model year, then the ten-year window, then the body-type average of exact heights. It falls back on its own, so a model year with a weight and no height gets an exact weight and a ten-year height. A row whose weight conflicts with its body type (below) gets no height either, and a motorcycle-, bus- or truck-coded row gets a height only when it got a weight to check it against.

The front-end height takes the same steps again, from the same trims. Its body-type average stands in only beside the body-type average height, so a model whose height is its own but whose side glass Transport Canada did not measure gets no front end. On a high-roof van (Sprinter, Transit) the roof stands well above the side glass, so the formula gives about 69 to 83 in there, more than the hood's height. [inference — mine, from the build]

Transport Canada measures cars, SUVs, vans and pickups only. Everything else is sorted into a class (`vehicle_class.py`), first rule that applies: the make and model in `vehicle-classes.csv`; the make alone there; a model on vPIC's motorcycle list for the make ([GetModelsForMakeYear](https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMakeYear/make/honda/vehicletype/motorcycle?format=json)), or a make vPIC lists only as a motorcycle maker; then the body type. A Transport Canada weight still wins where there is one, and a light-vehicle weight on a two-wheeler, or one under 3,000 lb on a bus or truck, is a conflict that leaves the row `unmatched`. The exception is a model vPIC lists as a motorcycle: a Honda Navi is not the Fit trim whose name ends in NAVI, so it takes the motorcycle's weight. A truck maker's name with no model sets the class only on a truck, commercial or unstated body type, never over a car, two-wheeler or bus. A full-size van (Transit, E-Series, Econoline, Express, Savana, ProMaster, Sprinter, NV) is its own class, by model in `vehicle-classes.csv`; compact vans (Transit Connect, ProMaster City, NV200) stay light vehicles, and a van model coded as a bus is a cutaway shuttle bus. A van written with no model (`FORD / VAN / WHITE`, `CHEVY/VAN`) is a full-size van when the maker sells full-size vans and no minivan (Ford, Chevrolet, GMC, Ram, Mercedes-Benz, Freightliner), or Dodge or Nissan on a body type other than Minivan or Passenger Car; a Honda or Toyota van stays with its body type. Ford sold the Windstar and Freestar minivans to 2007, so an older `FORD/VAN` may be one; the text does not say. SCOOTER or MOPED in the text sets a two-wheeler's type over the body type (`HONDA SCOOTER` on a Motorcycle row is a scooter). A two-wheeled body type with a make that builds no motorcycles (`TOYOTA` on a Motorcycle row) is classed by the body but gets no weight. vPIC's motorcycle makers include three-wheelers that are not motorcycles (Westward's GO-4, Cushman, Arcimoto), which `vehicle-classes.csv` classes as light vehicles. A trim whose side glass is more than half its overall height is taken as a data-entry error for the front end (a Cadillac CT6 year reads 22 in). A two-digit `vehicle_year` (`15`) is not read as a model year.

The `type_typical` weights [primary — read 2026-11-28]:

| Type | Curb weight (lb) | Basis |
| --- | ---: | --- |
| motorcycle | 483 | Mean of the [Kawasaki Ninja 400](https://www.kawasaki.com/en-us/products/ProductSpecSheetPDF/2023-ninja-400-abs) (366), [Ninja 650](https://www.kawasaki.com/en-us/products/ProductSpecSheetPDF/2025-ninja-650) (426), [Honda Rebel 500](https://hondanews.com/en-US/releases/release-17db0ac392e05757a316a011940246aa-2024-honda-rebel-500-specifications) (408), [Yamaha MT-07](https://yamahamotorsports.com/models/26-mt-07/specs) (403, wet) and [Harley-Davidson Street Glide](https://www.harley-davidson.com/us/en/motorcycles/touring/street-glide.html/specs.html) (811, in running order) |
| scooter | 273 | Mean of the [Yamaha Zuma 125](https://yamahamotorsports.com/models/25-zuma-125/specs) (282, wet) and [Kymco Like 150i](https://kymcousa.com/wp-content/uploads/2026/03/2026-Like-150i-ABS-Specs.pdf) (264, dry) |
| full-size van | 5,590 | Mean of the model-year 2015 to 2020 Transport Canada curb weights of the Ford Transit (5,428), Chevrolet Express (5,705), GMC Savana (5,705), Ram ProMaster (4,810), Mercedes-Benz Sprinter (5,726) and Nissan NV (6,167), each the mean of its yearly trim means, from vPIC's [GetCanadianVehicleSpecifications](https://vpic.nhtsa.dot.gov/api/vehicles/GetCanadianVehicleSpecifications/?Year=2018&Make=Ford&units=US&format=json); compact vans, cutaways and chassis cabs left out [NHTSA vPIC — queried 2026-11-28] |
| moped | 187 | Mean of the 50cc [Honda Ruckus](https://hondanews.com/en-US/releases/release-e0c816b4a481bcc6ec2e6d14110269f2-2025-honda-ruckus-specifications) (194) and [Metropolitan](https://hondanews.com/en-US/releases/release-f61ab7d13cb83fb181b8bc22df183db6-2024-honda-metropolitan-specifications) (179) |
| GVWR class 3, 4 | 8,200 | Midpoint of the 7,650 to 8,750 lb empty weight range in [NRC (2010), Table 2-1](https://www.nationalacademies.org/read/12845/chapter/4) |
| GVWR class 5 | 10,150 | Midpoint of 9,500 to 10,800 lb, same table |
| GVWR class 6, 7 | 13,000 | Midpoint of 11,500 to 14,500 lb, same table |
| GVWR class 8 | 27,000 | Midpoint of 20,000 to 34,000 lb, the table's class 8 straight trucks |

The Honda PCX's 291 lb was found only in a search result, so it is left out of the scooter mean. The GVWR classes are [DOE's](https://afdc.energy.gov/data/10380): class 3 is 10,001 to 14,000 lb, class 6 19,501 to 26,000, class 8 over 33,000. vPIC gives a GVWR only when it decodes a VIN, and the crash tables carry no VIN, so each truck model's class in `vehicle-classes.csv` is read from the maker's page and cited there. Where a maker gives a range of classes (Freightliner M2 106, "6-8"), the lowest is taken. Rows whose class came from a search result alone, or from no page, say `[model knowledge — verify]` in that file. A make whose range sits almost all in one class (Peterbilt, Kenworth, Mack, Western Star, Hino) gets that class when no model is written; Freightliner, International and Isuzu, which sell across classes, get none.

Of the 140,843 parties rows, 109,978 are motor vehicles. Among those, 98% with any text get a clean make and 31% a model; before 2018 the field is mostly a make alone. 93% of rows with a model get that model's own weight. [DataSF 8gtc-pjc6 — queried 2026-11-25; NHTSA vPIC — queried 2026-11-28]

| Method | Weight rows | Share | Height rows | Front-end rows |
| --- | ---: | ---: | ---: | ---: |
| `exact_make_model_year` | 29,200 | 27% | 29,201 | 29,126 |
| `model_10yr_avg` | 1,482 | 1% | 1,487 | 1,513 |
| `type_typical` | 8,226 | 7% | | |
| `body_type_avg` | 56,972 | 52% | 56,963 | 56,963 |
| `unmatched` | 14,098 | 13% | 22,327 | 22,376 |
| `not_applicable` | 30,865 | | 30,865 | 30,865 |

Shares are of motor-vehicle rows. Of the `type_typical` rows, 7,779 are motorcycles, scooters or mopeds, 182 heavy trucks, 165 medium trucks and 100 full-size vans named with no model. Away from `type_typical`, the height method differs from the weight method on 49 rows.

By class, of the motor-vehicle rows: 87,542 light vehicles, 7,908 motorcycles or scooters, 2,486 buses, 583 full-size vans, 182 heavy and 178 medium trucks, 27 pieces of construction equipment, and 11,042 with no class, most of them a make and no model on a `Not Stated` body type. Of the non-motor rows: 10,790 bicycles, 1,980 e-scooters or boards and 687 e-bikes; 4,637 of them carry a brand.

Known gap: 615 rows on a heavy-truck body type (Truck or Truck Tractor 225, Two Axle Truck 101, Semi 82, and the tow, tank, fire and trailer types) have no class, 490 of them with a make. A make with no model there does not say which GVWR class the truck is in.

The body-type averages: Passenger Car 3,299 lb, Sport Utility Vehicle 4,012, Minivan 4,416, Police Car 4,446, Pickup or Panel Truck 4,745. In height: Passenger Car 58.4 in, Police Car 65.5, Sport Utility Vehicle 67.4, Minivan 70.9, Pickup or Panel Truck 73.2. In front-end height: Passenger Car 41.8 in, Police Car 47.5, Sport Utility Vehicle 49.3, Minivan 50.1, Pickup or Panel Truck 53.3 (`body-type-averages.json`). Most `unmatched` rows are a make with no model on a body type with no average: Not Stated or a bus. Buses have no typical weight yet. `match-summary.json` has the full counts, for victims too.

## How the strings are read

`vehicle_parse.py` reads each string in this order and stops at the first rule that is sure. Anything it is not sure of stays empty with a reason, which is the rule throughout: nothing is guessed.

1. Upper case, drop colour words, parenthesised notes and engine sizes, split on `/ | , ;` and ` - `. An engine size is a displacement run into a model (`3.0CL`, so `ACURA/3.0CL` is an Acura CL), one with an L or T (`2.5L`, `1.8T`), a bare one at the end of a segment after a word (`HONDA ACCORD 2.4`), or a V cylinder count (`V6`). A bare number elsewhere can be the model (`GENZE/2.0`, `BMW/5.28i`), and `I4` is BMW's i4, so neither is dropped.
2. Make: the leading one to three words, squashed to letters and digits, against vPIC's makes for cars, trucks, MPVs, buses and motorcycles and against `make-aliases.csv` (NCIC codes, short forms such as `MB`, `HON`, `TSMR` and `FOR`, and misspellings). A misspelling is read only against a make with at least 50 rows spelled exactly, with the same first letter and one edit. `MINI VAN` is a minivan, not a MINI. A second common make written after the first or after an OR (`Toyota or Honda`, `CHEVY/CHRSYLER`) leaves the make empty: the officer was unsure.
3. Model: against vPIC's model names for that make, plus the models `vehicle-classes.csv` adds (`HINO 268`, `LANCE CABO`), squashed the same way (`RAV-4`, `RAV 4` and `Rav4` are one key), then model aliases, series codes (`G37S` is a G37, and `GLC 300` written as two words a GLC-Class), unambiguous abbreviations (`HIGHLAND`, `TOY/CAM`), motorcycle families (`NINJA` is the Ninja, the first word of the Ninja 400, Ninja 650 and the rest), and misspellings of all-letter words (`CORROLLA`, `PRUIS`, `ELENTRA`). A colour or load rating run onto the model is taken off when what is left is a model of the make (`XC90BLACK`, `ROGUEBLK`, `TRANSIT250`), and body words before the model are skipped (`NISSAN/VAN/NV1500`).
4. A model with no make, or under a make that does not build it: a trim run onto the model is taken off (`EquinoxLTZ`, `CAMRYXLE`, but not `FXDLS`, which a Harley model name begins with). A string that opens with a model only one car maker builds, followed by nothing but colours, trims or body words, takes that maker (`EQUINOX/CHEVY`, `CAMRY/4D`). A model named under a common car maker that does not build it takes the maker that does when exactly one does (`BUICK MARINER` is a Mercury Mariner, `HONDA/PRIUS` a Toyota Prius). Bicycle brands and words that are also model names (`GIANT`, `KONA`, `RAPTOR`) are never read this way.
5. Model year: Chrysler sold the Ram pickups as Dodges to model year 2010 and as Rams from 2011, and vPIC files them that way, so a 2018 `DODGE/RAM1500` comes out as RAM 1500 and a 2005 `RAM/1500` as a Dodge Ram 1500. The early M-Class, which Transport Canada files as `ML320`, takes its own trims.

What the rules refuse, each a case the self-check below caught: `NINJA` is the Ninja family, not the Ninja 7 that adds one character. `CHEVELLE` is not the Chevette. `SPART` is Spartan fire apparatus, not SMART. `YW125` and `CMX500` are model codes where one character is a different model. `PRE RUNNER` is a Tacoma trim, not the Previa. `VESPA/PIAGGIO` names the maker, not the Piaggio Fly. Bicycle brands that are also vPIC motorcycle makers (`TITAN`, `RIDLEY`) are not read as vPIC makes: a bicyclist's `vehicle_make_clean` is the brand `bicycle-brands.csv` names, or empty.

## Data quality

Two stratified random samples of 200 distinct strings each (in each, 60 with 20 or more rows, 60 with 3 to 19 and 80 with 1 or 2) were read by hand against the parser's output. Of the 400, the parser reads 395 right and 1 wrong, and leaves 4 empty that a person could read. The wrong one is an e-scooter brand that shares its name with a vPIC motorcycle maker; the build leaves the make empty for non-motor parties. The samples informed the rules, so the rate on unseen strings may be lower. Every string read by a misspelling, abbreviation or series rule, about 1,000, was also read by hand. [inference — mine, from the samples]

Random samples of rows, not strings, give the rate a reader meets. They are drawn from the 42,128 motor-vehicle parties since 2018 with make text. A sample of 300 rows (seed 20261130), read by a Fable agent, had 26 wrong before the 2026-11-28 fixes and 9 after. Six of the nine are motorcycle or scooter model codes, which already take a typical weight by type. A fresh sample of 50 that no rule was written against (seed 20261131) had 2 wrong, both now read: a trim run onto the model (`EquinoxLTZ`) and a model the officer put under the wrong make (`BUICK MARINER`). [inference — mine, from the samples]

Stratified samples of 500 rows cover the two-wheelers and micromobility as well: 325 motor-vehicle rows, 75 motorcycles, scooters and mopeds, 40 bicycles, 30 e-bikes and 30 e-scooters or boards each, weighted back to the 113,594 party rows with make text (where the micromobility strata are about 6%). Each round is a fresh draw graded before its own fixes. "Class or weight" counts the errors that change a row's class or weight; "all" adds a make, brand or model left empty that does not.

| Round | Seed | Graded by | All wrong | All, weighted | Class or weight, weighted |
| --- | --- | --- | --- | --- | --- |
| 1 | 20261129 | the parser's author | 26 | 3.1% | |
| 2 | 20261130 | the parser's author | 21 | 1.9% | |
| 3 | 20261201 | the parser's author | 16 | 1.5% | |
| 4 | 20261202 | the parser's author | 17 | 1.5% | |
| 5 | 20261210 | a Fable agent | 22 | 2.2% (plus or minus 1.2) | 1.2% |
| 6 | 20261211 | the parser's author | 13 | 2.0% (plus or minus 1.3) | 1.1% (plus or minus 1.0) |

Pooled over rounds 4 to 6, the motor-vehicle stratum is 11 wrong of 975 (1.1%, 95% Wilson interval 0.6% to 2.0%), 7 of them changing a class or weight (0.7%, 0.4% to 1.5%). A single round of 325 cannot show a rate under 1%: none wrong still leaves an upper bound of 1.2%. Every wrong row in rounds 1 to 6 now reads right except five: a Jazzy power wheelchair coded as a motor driven cycle, two brands no list carries (Bestou, Ankai), a Ford upfitter's van (`FORD/NOR-CALVAN`) and a Spartan fire truck that takes no class on its heavy body type. Not counted as wrong: a motorcycle model code read as no model, since the row takes its type's typical weight either way, and a model truncated so it fits two models (`SANTA F`, `PORSCHE/718`). [inference — mine, from the samples]

The checks in `vehicle_checks.py` run after every build, on the new files, before they replace the last good build. A failing check keeps the previous build and exits 1:

- row counts against a floor and within 2% of the previous build, and exactly equal to each DataSF input
- keys unique; key fields never empty
- every victim's party is one parties row, and every party's crash is a crash row
- a victim's vehicle columns equal its party's, height included
- per row: a known method, a weight exactly when the method gives one, a reason whenever it fell back, no model without a make, and the weight in bounds by class where there is one and body type otherwise: 1,500 to 14,000 lb for light vehicles and full-size vans, 150 to 1,500 for motorcycles and scooters, 3,000 to 80,000 for buses and trucks
- per row, for the class: a known class, a GVWR class on every truck and only there, in its class's range, `type_typical` only on a two-wheeler, a truck or a full-size van, and no weight on construction equipment
- per row, for the height: a known method, a height exactly when the method gives one, `not_applicable` exactly when the weight's is, and the height in bounds: 40 to 120 in for light vehicles, 25 to 70 for motorcycles and scooters, 40 to 160 for buses and heavy trucks
- each common body type's average weight in its range (Passenger Car 2,800 to 3,800 lb, Sport Utility Vehicle 3,500 to 4,800, Pickup or Panel Truck 4,000 to 5,800, Minivan 3,800 to 4,900). The per-row bounds are wide enough to hold a light vehicle's weight in kilograms, so this is the check that catches a unit error
- each common body type's average height in its range (Passenger Car 54 to 62 in, Sport Utility Vehicle 63 to 72, Pickup or Panel Truck 68 to 78, Minivan 66 to 75), which catches a height in centimetres or feet
- per row, for the front end: the same rules as the height, 20 to 90 in for light vehicles, and below the overall height; each common body type's average front end in its range (Passenger Car 37 to 46 in, Sport Utility Vehicle 44 to 54, Pickup or Panel Truck 48 to 59, Minivan 45 to 55)
- match-rate floors a few points under the build they were set on: 84% of motor-vehicle rows with a weight, 6% `type_typical`, 85% with a class, 76% with a height and 76% with a front end, 24% with an exact one of each, and 99% of the rows not weighed by type whose height method is the weight's
- `golden.csv`: 112 hand-read strings, including every error the self-check found, each of which must read as written

`tests/vehicle-fields-test.py` feeds a made-up table through the build and shows each check failing on the bad input it is for: a duplicated input row, a dropped output row, a short read, a 50,000 lb car, a weight with no method, a victim with no party, a wrong golden row, a missed rate floor and a body-type average in kilograms. `Fixes` runs one hand-read row through the build for each 2026-11-28 fix: `ACURA/3.0CL`, `SKYTRAK/10054`, `KAWASAKI/NINJA` (also coded as a car), `LANCE/CABO`, a Honda PCX, a Honda coded as a moped, `Hino 268`, `MERZ/ML320`, a 2018 `DODGE/RAM1500` and a 2010 `RAM/1500`, and a Camry's front end; and for the five rows of the second 2026-11-28 sample, `MB/SPRINTER/WH`, `FORD / VAN / WHITE` (a full-size van at the van weight, where a Nissan or Toyota van coded Minivan stays a light vehicle), `Jaguar/ XKR/ Green`, `VOLVO/XC90BLACK` and `LNDR/DEFN/BLK`. The parser tests cover a colour run onto a model, `MINI VAN`, a body word before the model, body words kept for the class and the average, two makes named, and `DODGE/RAM`, which is not two makes. The checks fail on `type_typical` on a car, a GVWR class off its range, a front end above the roof, a truck's weight on a motorcycle and a front-end average in centimetres. For heights it shows the same for a car 145.5 in tall, a height with no method, a victim whose height differs from its party's, a missed height floor and a body-type average in centimetres.

## Sources

- DataSF [Traffic Crashes Resulting in Injury: Parties Involved](https://data.sfgov.org/d/8gtc-pjc6), [Victims Involved](https://data.sfgov.org/d/nwes-mmgh) and [Traffic Crashes Resulting in Injury](https://data.sfgov.org/d/ubvf-ztfx). [DataSF 8gtc-pjc6, nwes-mmgh, ubvf-ztfx — queried 2026-11-25]
- NHTSA vPIC: [GetMakesForVehicleType](https://vpic.nhtsa.dot.gov/api/vehicles/GetMakesForVehicleType/car?format=json), [GetModelsForMake](https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMake/toyota?format=json) and [GetCanadianVehicleSpecifications](https://vpic.nhtsa.dot.gov/api/vehicles/GetCanadianVehicleSpecifications/?Year=2020&Make=Toyota&units=US&format=json), whose `CW` is curb weight in pounds, `OH` overall height in inches and `C` the side glass height, and [GetModelsForMakeYear](https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMakeYear/make/kawasaki/vehicletype/motorcycle?format=json) for motorcycle models. [NHTSA vPIC — queried 2026-11-28]
- Transport Canada, [Guide to the Canadian Vehicle Specifications Database](https://open.canada.ca/data/dataset/913f8940-036a-45f2-a5f2-19bde76c1252/resource/15dd7a58-f8c1-4ff0-84bf-200198ea17fb/download/guide_to_the_canadian_vehicle_specifications_databaseen.pdf) (2012), section 4.8: "The C-dimension is defined as the maximum vertical height of the side glass." [primary — read 2026-11-28]
- Justin Tyndall, [Pedestrian deaths and large vehicles](https://uhero.hawaii.edu/wp-content/uploads/2024/01/UHEROwp2401.pdf), UHERO Working Paper 2024-1, later in *Economics of Transportation* 37 (2024). The front-end height is his: "I assume this distance to be 6 cm for all vehicles and therefore calculate front-end height as Overall Height - Window Height - 6 cm" (p. 7). His window height is the CVS side glass height `C`. [primary — read 2026-11-28]
- The motorcycle, scooter and moped spec sheets, NRC (2010) and the truck makers' pages are linked in the tables above and in `vehicle-classes.csv`. [primary — read 2026-11-28]
- The NCIC make codes in `make-aliases.csv` are read from the data itself, each checked against the models written beside it. [inference — mine]
