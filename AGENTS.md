# Agent instructions

Before any implementation, read docs/PRODUCT_DESIGN.md, docs/ROADMAP.md and library.lock.json. Use the exact Library commit recorded there. Read Library/AGENTS.md and MANIFEST.json. Search with `python tools/find_tool.py "graph-interaction"` or `python tools/find_tool.py --id SP11` in the Library checkout.

Record tool IDs, upstream commit, source path, dependencies, license, adaptation and independent acceptance tests in each task. ARCHIVED/HOLD is not production-ready. Never copy a complete reference app into this application. Keep raw data immutable, separate semantic and cosmetic settings, and expose warnings rather than silently guessing or falling back.

No public redistribution of restricted source, private experimental data, or collaborator code with unknown rights. Do not start implementation without authorized work package and approved predecessor gate. Use one implementer and an independent reviewer; no automatic scheduled workers. Do not modify VitriFit or PolyLab from this repository.

Thuan reference intake: public publication authorization recorded in Library/sources/thuan-electrochemistry/SOURCE.json. Search IMP-03, CV-03, COND-01, SIG-01 and other groups using the shared CLI. Both original HTML sources are now available. ARCHIVED denotes complete original source availability, not validation. Read the source paths and exact module ranges in the pinned MANIFEST.json; legacy excerpts are historical probes only. Publication approval does not establish a general software license or scientific release approval. Do not treat either as production-ready.

## Library v0.4 draft
Use the exact commit in library.lock.json. From Library root: `python tools/get_tool.py --wp WP3`, `python tools/get_tool.py --id EIS-03 --verify`, or `python tools/get_tool.py --id EIS-03 --bundle ./scratch/eis-reference`. The extracted reference modules are not production-approved. Follow docs/AGENT_TOOL_WORKFLOW.md in Library. KPA independent numerical and overlay candidates passed limited local tests; independent validation and approval are still required. No implementation gate is opened by this pin.
