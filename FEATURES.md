# Features of the Library tools and where they are in the app

**Integrated**: a working calculation in the app, with tests. **Partly** or **blocked**: the gap is named. "Integrated" says that the function is available and agrees with calculated data; it does not say that the method is qualified for real measurements.

## KPA-CV-01 (`app/lib/kpa_cv.mjs`): technique CV
| Library function | In the app | State |
|---|---|---|
| `Dunn.segments`, `cycleInfo`, `pickCycles`, `findScanRate`, `sweepIntegrals`, `Kin.findPeak`, `Kin.peakAt`, `detectSign` | Cycles, peaks and area | integrated |
| `prepareCurves`, `Dunn.buildGrid`, `interpBranch` | used by all calculations of a scan-rate series | integrated |
| `dunn` (`fitAll`, `bValue`, `contributions`, `autoRange`, `linearityScore`) | Dunn: k₁, k₂, b-value | integrated |
| `trasatti` (`charges`, `autoLinear`) | Trasatti | integrated |
| `kinetics` (`Kin.analyze`, all 7 models) | Kinetics: Randles–Ševčík, Nicholson, irreversible, Laviron, thin film, semi-infinite, finite diffusion | integrated |
| `storagePerformance` | Capacitance, capacity, Ragone | integrated for current, per area, per mass and per volume |
| `Dunn.parseText`, `analyzeSheet`, `harmonizeUnits` | the app's own importer does this | not used, to avoid a second parser |
| `forwardDir` | helper inside the calculations above | integrated through them |

## KPA-GCD-01 (`app/lib/kpa_gcd.mjs`): techniques Charge–discharge and Flow battery
| Library function | In the app | State |
|---|---|---|
| `gcdSeries` | Capacity, capacitance, ESR, energy, power, efficiencies, Ragone; per mass, area or volume; C-rate and utilization against a stated theoretical capacity | integrated; C-rate and utilization are arithmetic of the app (`cRates`), tested against n·F/(3.6·M) |
| `rfbCycling` | Cycling, retention, fade (both techniques); CE, VE, EE, utilization, energy per volume, flow factor | integrated |
| `polarizationSet` | ASR, peak power, losses, voltage efficiency, ASR against SOC | integrated |
| `ocvFit`, `pseudoOCV` | OCV/Nernst; pseudo-OCV from slow cycling | integrated |
| `selfDischargeSet` | Self-discharge; crossover current for a flow cell | integrated |
| `rfbTheoretical`, `RFB` generators | theoretical capacity; example data | integrated |
| `avgMetrics`, `linR2`, `Dunn` | helpers inside the calculations above | integrated through them |

## KPA-ECHEM-BASIC-01 (`app/lib/kpa_echem_basic.mjs`): techniques Electrocatalysis and Electrolyzer
| Library function | In the app | State |
|---|---|---|
| `rheOffset`, `rheEquation`, `iRCorrect`, `polarization`, `tafel`, `activity`, `reaction` | LSV; each correction applied once and listed in the table "Corrections" | integrated (25 °C constants; other temperatures give a warning) |
| `cdl`, `ecsa` | C_dl, roughness factor, ECSA | integrated |
| `stability` | Stability, drift (as measured, no RHE or ohmic correction) | integrated |
| `faradaicEfficiency` | Faradaic efficiency from typed amounts | integrated |
| `Electrolyzer.analyze` (all 9 types, own products) | Full cell: losses, efficiency, kWh/kg, rate, conversion, saving | integrated |
| `Electrolyzer.durability` | Durability | integrated |
| `REACTIONS`, `ecUI` | lists of reactions and cell types in the forms | integrated |
| `atCurrent`, `atOverpotential`, `branch`, `toRHE`, `refPotential`, `REFERENCE_ELECTRODES`, `ErevT`, `ErevWater`, `kWhPerKg`, `feedMol`, `linfit`, `interp`, `F`, `Rg` | helpers and constants; the calculations above already contain them | no calculator of their own |

## The app's own: technique Film conductivity (`app/src/suite/film.mjs`)
| Function | In the app | State |
|---|---|---|
| `stepsOf`, `bandResistance`, `filmOf` | 4 bands: R from the slope of V against I over current steps or a sweep, sheet resistance R·w/L, σ = L/(R·w·d); offset, drift, a bent line and reversed leads are named | integrated; exploratory. Bands across the whole film only, not four point pins |
