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
