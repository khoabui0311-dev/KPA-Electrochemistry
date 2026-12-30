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

## KPA-PIEZO-01 (`app/lib/kpa_piezo.mjs`): technique Piezoionic
Every screen and file of the two piezoionic techniques says what it is: toy, recording analysis, physical simulation, or a model fitted to a recording (`app/src/suite/nature.mjs`).

| Library function | In the app | State |
|---|---|---|
| `detectEvents` (the rest is the app's own, `app/src/suite/piezo_history.mjs`) | Every press, what to test next, and τ from presses with different holds (not when the voltage already changes its sign during the hold); raw OCV fitted with the model and the fixed times that the user chooses. The fit sees only its own presses; later ones compare the models (exploratory), the last ones are a holdout for the chosen model alone | integrated; the models describe a curve and do not identify a mechanism. A holdout from the same recording does not replace a fresh one |
| `detectEvents` (the rest is the app's own, `app/src/suite/piezo_sync.mjs`) | Force, displacement and raw voltage on one clock: press, hold, release and recovery of each channel, with its file, column and unit; a separate unloaded recording to compare with | integrated; read from the points, nothing resampled, subtracted or filled in; no force from the voltage |
| `loadChannel`, `detectEvents` | Load as stress, force, strain, displacement or analog signal; events from the load, the voltage or typed | integrated |
| `analyzeEvents`, `medianTaus`, `sensitivitySummary` | Events: τ, amplitude, sensitivity; the model is chosen by the user. “Compare all” gives a table and chooses none | integrated |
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
| none: `app/src/suite/gel_model.mjs` | Play: a gel to press by hand with memory, drift and a weaker release to switch on, and a mystery gel to solve | a toy with round numbers, marked as such; nothing of it is saved or used by a calculation |
| `PzSim` through `simulation_lab.mjs` | Press a gel and see what happens: a question, few inputs, a picture of the pressure and flow of the liquid step by step; one input changed from run to run | integrated, exploratory; the picture is for discs only |
| `simulate`, `PzSim`, `PzFit` | Simulate the voltage: layer (1D), disc (2D), strip (3D); thin or resolved double layers; press and release, measured load, given pressure difference; progress and Stop; optional second run with a finer mesh | integrated |
| `scalesOf` | Characteristic times and lengths | integrated |
| `MAT` (bulk values of three gels without the electrodes) | the same numbers are in the five examples | not offered separately |
| `sim.fields` | Profiles of concentration, potential and pressure along a line | integrated; maps of a whole section: KPA-PZSIM-02 below |
| `unitResponse`, `mechanicsFit` | E and permeability from displacement | integrated |
| `voltageFit`, `fittable`, `FIT_PARAMS` | Fit of one to five chosen parameters; correlated, weak and ineffective ones are named | integrated |
| `applyMechanics` | none | not used: fitted values are never put into another calculation by themselves; the user types them |
| resolved double layers in 3D | none; the form says why | **blocked**, see KPA-PZSIM-02 below |
| voltage split by mechanism, scoring of simulation against measurement (in Thuan's original page) | Parts of the voltage; Measurement against model | integrated through KPA-PZSIM-02 below |

## KPA-PZSIM-02 (`app/lib/kpa_pzsim_analysis.mjs`): studies of a simulation
New and **not independently reviewed**. It only reads the engine's results; the engine is unchanged. Evidence: [qualification in the Library](https://github.com/khoabui0311-dev/Library/blob/6b7188a4bdc7107299156e25a2b9d6ea0acf854d/research/pzsim-qualification/README.md). This one file has its own Library commit (`pins` in `library.lock.json`), so results of the other techniques stay valid.

| Library function | In the app | State |
|---|---|---|
| `FIELDS`, `VIEWS`, `fieldsOf`, `fieldProblem`, `fieldValues`, `stepAt`, `section`, `kymograph`, `runRange` | Field maps in 1D, 2D and 3D: one rectangle per cell of the solver, no smoothing; value under the pointer, CSV, SVG, PNG | integrated; exploratory |
| `MECHANISMS`, `mechanismsOf`, `without`, `splitResult` | Parts of the voltage: the same cell without the ticked mechanisms, always with the remainder | integrated; a difference is not a share |
| `TERMS`, `electrodePath`, `pathTerms`, `meanTerms` | Parts of the voltage: terms along a path that the user chooses | integrated with thin double layers; with resolved ones **blocked**: the electrode terms are not defined there |
| `WEIGHTS`, `GAPS`, `ALIGN`, `score`, `interpolate`, `compareOriginal` | Measurement against model: the user chooses window, weights, zero, factor and, for weights by time, what a stretch without points counts; none has a default. The weights are shown | integrated |
| `unresolvedVoltage` | Every calculation with a voltage: warning, mark on the result, in CSV, record and figure, no scores, no reading of a mesh study and no fit, where liquid leaves through an electrode whose capacitance, or potential behind a leak, follows the pressure | integrated; the solver itself is unchanged, so this voltage stays **not resolved** |
| `feedback` | Size of the push of the electric field on the liquid, which the model leaves out | integrated; no limit and no correction |
| `conservation`, `drainageLayer` | Balances and warnings with each study | integrated |
| `CONVERGENCE`, `refinement`, `cost`, `mechanicsSteps`, `mechanicsResponse` | Mesh and time steps: at least three levels; "steady" needs four; never "converged" | integrated |
| `resolvedLayers3D` | none | **blocked**: a true Debye length (0.16 nm in the example) is smaller than the ion and needs about 1.3 TB; widened layers change the voltage; some boundary conditions are not established |
| absolute voltages of 2D and 3D cells | shown, marked exploratory | **not qualified**: no settled independent 3D reference, no real data |
