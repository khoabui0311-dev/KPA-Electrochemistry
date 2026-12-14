# Product design — proposed

Standalone local-first app, future KPA module. Primary workflow: import/paste → workbook → graph → analysis → export. Quick Analysis defaults to no project. Research Project uses the same workspace with optional materials, samples, experiments and experiment series.

## Minimal interface
One central canvas with Workbook / Graph / Results tabs. Toolbar Import, Plot, Analyze, Export. Project drawer and contextual analysis inspector collapsed by default. No persistent dashboard. Advanced settings appear only when requested. Preserve visible scientific assumptions and diagnostics.

## Core interactions
Excel-like paste and explicit X/Y/error column roles; stable row/column IDs; graph point ↔ source row; overlay multiple curves; double-click axes/legend/series; drag fitting ranges; annotate, zoom/reset, export. Separate raw read-only measurements from derived data. Copy cosmetic style only, not axis scale, direction, unit or analysis settings.

## Scientific behavior
Import preview shows encoding, decimal convention, units, row exclusions and technique suggestion. Unknown metadata blocks only dependent calculations. Experiment series distinguish controlled variables and replicates; compare compatible conditions. Results carry input revision, method version, settings, residuals, uncertainty, warnings and status. Mark stale results when inputs change; freeze publication snapshots explicitly.

## Pilot scope
Basic table formats first, instrument readers only with real fixtures; Nyquist/Bode and explicit resistance → conductivity; multi-rate CV cycle selection, charge, Dunn and b-value; reproducible export. General circuits, GCD, LSV/Tafel, Trasatti, kinetics after dedicated gates. Advanced simulation and AI features deferred.

## Architecture option
Modular monolith, dataset-centric backend, workbook-first frontend. React/TypeScript + local Python/NumPy/SciPy and SQLite are proposals; renderer and desktop packaging selected after usability/performance spike. No microservices or forced cross-module migration.

UX approval requires owner walkthrough of quick import/plot, direct graph edits/range selection and publication export. These are specifications, not implemented features.
