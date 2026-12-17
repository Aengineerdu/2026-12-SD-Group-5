# The Yards at Subaru Park — Parking, Pedestrian Safety & Phasing Simulator

An interactive, self-contained HTML5 web simulation for evaluating parking lot layouts, pedestrian safety, game-day fill/exit performance, and construction phasing for **The Yards Entertainment Facility** redevelopment of **Lots E and G** adjacent to Subaru Park in Chester, Pennsylvania.

Built to support **Drexel University SD CAEE-5** students in exploring quantitative design trade-offs based on the Fall Term senior design report by **BEMO Engineering, LLC**.

---

## Key Features

- **4 Interactive Site Layouts (3 Design Proposals + Current Baseline):**
  - **Layout A — 90° Perpendicular Grid (Two-Way):** Maximizes raw parking stalls using 9'×18' stalls and 24' two-way aisles.
  - **Layout B — 60° One-Way Angled + Central Pedestrian Spine:** Uses 18' one-way aisles and a curbed 14' ADA pedestrian promenade to minimize vehicle–pedestrian conflicts and speed up exit flow.
  - **Layout C — Stadium-Aligned Bays + Green Edge & Rideshare Loop:** Aligns aisles with fan desire lines toward Subaru Park, integrates wider perimeter bioswales (Chester Ch. 477), adds a rideshare/ADA drop-off loop, and provides a dedicated 20' fire/emergency lane.
  - **Baseline — Existing Unstructured Gravel Lot:** Models current site conditions (unpaved gravel, zero ADA stalls, 1 unverified storm drain, high pedestrian conflict risk).
- **Live Tweaks & Game-Day Scenarios:**
  - Switch between **Post-Match Exit** and **Pre-Match Fill**.
  - Adjust **Exit Gate Configuration (2–4 lanes)**, **Construction Phase (Completed, Phase 1, Phase 2, Phase 3)**, **Perimeter Bioswale Width (0–24 ft)**, **Speed Humps**, **Traffic Control Officers (TCOs)**, **Target Occupancy**, **% Fans Lingering at The Yards**, and **Weather/Lighting**.
- **All-Layout Benchmark Matrix & CSV Export:**
  - Runs a deterministic comparison across all 4 layouts on **Capacity, ADA Compliance, Phasing Resilience, Time to Fill, Time to Exit (90% & 100%), Street Queue Spillback, Safety Index, Walk Distance, Green/Stormwater Area, and Estimated Cost**.
  - Includes adjustable **Stakeholder Priority Weights** and one-click **CSV Export** for student reports.

---

## Deploying on GitHub Pages

This project has **zero external dependencies** and requires no build step:

1. Push the contents of this folder (`index.html`, `simulator.html`, `styles.css`, `sim.js`, `methodology.html`, `credits.html`, `README.md`, `LICENSE`) to your GitHub repository.
2. In GitHub, open **Settings → Pages**, select the branch (e.g., `main`) and root folder (`/`), and save. Visitors will land on the Welcome page (`index.html`) with a direct launch button into `simulator.html`.
3. Alternatively, open `index.html` (or `simulator.html`) directly in any modern web browser for local/offline use.

---

## Credits & AI Provenance

- **Concept & Faculty Direction:** Drexel University SD CAEE-5 (*Faculty Consultant*)
- **Simulation Modeling, UI Design & Coding:** Google Antigravity (`Gemini 4 Neon`)
- **Source Engineering Problem:** *The Yards Entertainment Facility* Fall Term Senior Design Report by BEMO Engineering, LLC
- **Third-Party Libraries:** None (pure HTML5 Canvas, CSS3, and vanilla ES6 JavaScript)
- **Live Site:** https://aengineerdu.github.io/2026-12-SD-Group-5/
- **GitHub Repository:** https://github.com/aengineerdu/2026-12-SD-Group-5
- **Documentation & Validation:** See [methodology.html](methodology.html) for calculation formulas, source publications (TRB HCM, ITE, ADA 2010, IFC, IES RP-20, FHWA SSAM, Chester Code), validation protocols, and potential future extensions.
- **License:** MIT License (`© 2026 Drexel University SD CAEE-5`) — see [LICENSE](LICENSE) and [credits.html](credits.html) for full attribution and model limitations.
