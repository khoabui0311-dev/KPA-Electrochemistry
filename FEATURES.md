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
| `storagePerformance` | Capacitance, capacity, Ragone | integrated for current, per area, per mass; per volume not offered |
| `Dunn.parseText`, `analyzeSheet`, `harmonizeUnits` | the app's own importer does this | not used, to avoid a second parser |
| `forwardDir` | helper inside the calculations above | integrated through them |

## KPA-GCD-01 (`app/lib/kpa_gcd.mjs`): techniques Charge–discharge and Flow battery
| Library function | In the app | State |
|---|---|---|
| `gcdSeries` | Capacity, capacitance, ESR, energy, power, efficiencies, Ragone; mass or area once | integrated |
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

## KPA-PIEZO-01 (`app/lib/kpa_piezo.mjs`): technique Piezoionic
| Library function | In the app | State |
|---|---|---|
| `loadChannel`, `detectEvents` | Load as stress, force, strain, displacement or analog signal; events from the load, the voltage or typed | integrated |
| `analyzeEvents`, `medianTaus`, `sensitivitySummary` | Events: τ, amplitude, sensitivity; the model is chosen by the user | integrated |
| `fitWholeRecording` | Fit of the whole recording | integrated |
| `periodicResponse`, `Piezo.fitBandpass`, `Piezo.hRD` | Lock-in and band-pass | integrated |
| `alignLoadLog`, `Piezo.resample` | Align a load log; the shift is typed by the user, never applied by itself | integrated |
| `polarizationFit` | Butler–Volmer fit | integrated |
| `cvRateSeries` | D and k⁰ from CVs at several scan rates | integrated |
| `PzGlobal`, `stepProgram` | whole-recording fit; example data | integrated through the rows above |
| `readRecording` | the app's own importer does this | not used, to avoid a second parser |
| `Piezo.eisTimes`, `apparent`, `interfaceOf`, `ionPair` (time scales and transport from an impedance fit) | not called here: see KPA-PIEZO-EIS-01 | integrated through KPA-PIEZO-EIS-01 |

## KPA-PIEZO-EIS-01 (`app/lib/kpa_piezo_eis.mjs`, own Library commit under `pins` in `library.lock.json`): technique Piezoionic
| Library function | In the app | State |
|---|---|---|
| `impedanceTransport` | Impedance: time scales, transport. σ, double layer, τ of interface, cell and voltmeter; r_ct, j₀, k⁰, D from a Warburg element. The user chooses and confirms the fit and says what its elements are | integrated, exploratory; checked with calculated data only |
| `transientDiffusivity` | D from τ_d or τ_r of a confirmed result, or typed | exploratory: the mechanism is an assumption |
| `ionDiffusivities` | D₊, D₋ and transport numbers of one 1:1 salt; which value is the cation is not known | exploratory: also needs the statement that the decay is diffusion of the salt |
| `LIMITS` | table "Not offered by this method" | **blocked**: the reasons are in the table and in `docs/PIEZO-EIS-01.md` of the Library |
| `circuitRoles`, `cpeC`, `eisTimes`, `apparent`, `interfaceOf`, `ionPair` | used by the functions above | integrated through them |

## KPA-PZSIM-01 (`app/lib/kpa_pzsim.mjs`): technique Piezoionic simulation
Every curve and record of a simulation is marked "simulated, not measured".

| Library function | In the app | State |
|---|---|---|
| `caseParams`, `CASES`, `caseNote`, `DEF` | The five examples as buttons that fill the form, with their description; values left as in the example gel are listed as such | integrated |
| `problems`, `inputProblems`, `engineProblems`, `engineParams` | Units, ranges and refusals by name | integrated |
| `simulate`, `PzSim`, `PzFit` | Simulate the voltage: layer (1D), disc (2D), strip (3D); thin or resolved double layers; press and release, measured load, given pressure difference; progress and Stop; optional second run with a finer mesh | integrated |
| `scalesOf` | Characteristic times and lengths | integrated |
| `MAT` (bulk values of three gels without the electrodes) | the same numbers are in the five examples | not offered separately |
| `sim.fields` | Profiles of concentration, potential and pressure along a line | integrated; maps of a whole section are **not integrated** (their drawing is not in the Library) |
| `unitResponse`, `mechanicsFit` | E and permeability from displacement | integrated |
| `voltageFit`, `fittable`, `FIT_PARAMS` | Fit of one to five chosen parameters; correlated, weak and ineffective ones are named | integrated |
| `applyMechanics` | none | not used: fitted values are never put into another calculation by themselves; the user types them |
| resolved double layers in 3D | none | **blocked**: the Library computes the strip with thin double layers only |
| voltage split by mechanism, scoring of simulation against measurement (in Thuan's original page) | a measurement can be drawn over the simulation, without a score | **blocked**: not in the Library |
