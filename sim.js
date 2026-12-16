/* ============================================================================
 * The Yards at Subaru Park — Parking, Pedestrian Safety & Phasing Simulator
 * Lots E & G Redevelopment, Chester, PA
 * Concept & Faculty Direction: Drexel University SD CAEE-5 (Faculty Consultant)
 * Simulation Modeling, UI & Code: Google Antigravity (Gemini 4 Neon)
 * License: MIT License (2026)
 * ============================================================================ */

(() => {
  'use strict';

  // ---- Site Constants (1 canvas px ≈ 1.0 ft in site frame, 620 ft × 540 ft ≈ 334,800 sq ft) ----
  const CANVAS_W = 960;
  const CANVAS_H = 720;

  // Site boundary in canvas pixels (scale = 1.10 px/ft -> 620ft = 682px, 540ft = 594px)
  const SCALE = 1.08; // px per ft
  const SITE_FT_W = 620;
  const SITE_FT_H = 540;
  const SITE_TOTAL_SQFT = SITE_FT_W * SITE_FT_H; // 334,800 sq ft (~7.69 acres)

  const SITE = {
    x: 112,
    y: 62,
    w: Math.round(SITE_FT_W * SCALE), // 670
    h: Math.round(SITE_FT_H * SCALE), // 583
  };

  // Building (Lot E: 46,000 sq ft two-story -> ~23,000 sq ft footprint? Report says 46,000 sq ft facility + 20,000 sq ft outdoor seating)
  // Using ~230 ft × 140 ft footprint (32,200 sq ft ground + 2nd floor/balcony = 46,000 sq ft GFA)
  // + 20,000 sq ft outdoor seating plaza (230 ft × 87 ft) directly south facing Subaru Park.
  const BUILDING = {
    x: SITE.x + Math.round(375 * SCALE),
    y: SITE.y + Math.round(18 * SCALE),
    w: Math.round(225 * SCALE),
    h: Math.round(145 * SCALE),
    gfaSqFt: 46000,
    footprintSqFt: 32625,
  };

  const PLAZA = {
    x: BUILDING.x,
    y: BUILDING.y + BUILDING.h,
    w: BUILDING.w,
    h: Math.round(88 * SCALE),
    sqFt: 20000,
  };

  // Key destination anchors (canvas coords)
  const SUBARU_GATE = { x: SITE.x + SITE.w - 110, y: SITE.y + SITE.h + 36 };
  const YARDS_DOOR = { x: PLAZA.x + 28, y: PLAZA.y + PLAZA.h * 0.52 };

  // Layout Metadata
  const LAYOUT_META = {
    A: {
      id: 'A',
      name: 'Layout A — 90° Perpendicular Grid (Two-Way)',
      shortName: 'Layout A (90° Grid)',
      desc: "9'×18' stalls · 24' two-way aisles · perimeter sidewalks & marked crosswalks",
      prompt: 'Compare Layout A and Layout B under Post-Match Exit at 90% occupancy. Notice how two-way aisles maximize stalls but create pedestrian crossing conflicts and exit friction.',
    },
    B: {
      id: 'B',
      name: 'Layout B — 60° One-Way Angled + Central Pedestrian Spine',
      shortName: 'Layout B (60° + Spine)',
      desc: "60° angled stalls · 18' one-way aisles · 14' curbed pedestrian promenade to The Yards & Subaru Park",
      prompt: 'Try toggling Traffic Control Officers (TCOs) and adjusting Fans Lingering at The Yards (0% → 35%) to see how one-way circulation + venue dwell time slash exit times.',
    },
    C: {
      id: 'C',
      name: 'Layout C — Stadium-Aligned Bays + Green Edge & Rideshare Loop',
      shortName: 'Layout C (Aligned + Green)',
      desc: "North-south bays aligned with fan walk paths · 20' dedicated fire lane · rideshare/ADA loop · wide bioswales",
      prompt: 'Slide Perimeter Bioswale Width from 0 ft to 24 ft to quantify the exact trade-off between green stormwater storage (Chester Ch. 477) and lost game-day parking stalls.',
    },
    BASE: {
      id: 'BASE',
      name: 'Baseline — Existing Unstructured Gravel Lot',
      shortName: 'Existing Gravel',
      desc: 'Unpaved gravel (61.4%) · no striped stalls or ADA spaces · 1 storm drain · unprotected pedestrian mixing',
      prompt: 'This baseline represents today’s Lots E & G conditions from the BEMO site visit. Use "Compare All Layouts" to quantify the safety and capacity gains of each design.',
    },
  };

  // ---- Application State ----
  const state = {
    layoutId: 'A',
    mode: 'exit', // 'exit' | 'fill'
    running: true,
    speedMult: 3,
    gates: 3, // 2, 3, or 4
    phase: 'complete', // 'complete' | 'phase1' | 'phase2' | 'phase3'
    bioswaleFt: 12,
    speedHumps: true,
    tco: true,
    showLeased: false,
    showHeatmap: true,
    occupancyPct: 90,
    yardsSplitPct: 25,
    weather: 'clear', // 'clear' | 'night' | 'rain'
    weights: {
      safety: 8,
      capacity: 6,
      flow: 7,
      green: 5,
    },
  };

  // ---- Live Simulation Runtime ----
  let geom = null;
  let simTimeSec = 0; // simulated seconds
  let cars = [];
  let peds = [];
  let conflicts = []; // {x, y, age}
  let totalConflictsLogged = 0;
  let totalPedTrips = 0;
  let peakQueueSpillback = 0;
  let targetCarCount = 0;
  let completedCars = 0;
  let timeTo90Min = null;
  let timeTo100Min = null;
  let spawnAccum = 0;
  let lastFrameMs = performance.now();
  let lastBenchmark = null;

  // Deterministic PRNG for reproducible layout generation & benchmarks
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- Geometry & Layout Generator ----
  function buildLayoutGeometry(layoutId, cfg) {
    const bioFt = layoutId === 'BASE' ? 0 : (layoutId === 'C' ? Math.max(12, cfg.bioswaleFt + 4) : cfg.bioswaleFt);
    const bioPx = Math.round(bioFt * SCALE);

    // Effective inner parking boundary after perimeter bioswale & sidewalk
    const padL = bioPx + (layoutId === 'BASE' ? 8 : 16);
    const padT = bioPx + (layoutId === 'BASE' ? 8 : 16);
    const padR = bioPx + (layoutId === 'BASE' ? 8 : 14);
    const padB = bioPx + (layoutId === 'BASE' ? 10 : 18);

    const inner = {
      x: SITE.x + padL,
      y: SITE.y + padT,
      w: SITE.w - padL - padR,
      h: SITE.h - padT - padB,
    };

    // Construction phase exclusion zone
    let closedZone = null;
    if (cfg.phase === 'phase1') {
      closedZone = {
        x: SITE.x + 8,
        y: SITE.y + Math.round(SITE.h * 0.48),
        w: Math.round(SITE.w * 0.62),
        h: Math.round(SITE.h * 0.50),
        label: 'PHASE 1 CONSTRUCTION — LOT G PAVING',
      };
    } else if (cfg.phase === 'phase2') {
      closedZone = {
        x: SITE.x + Math.round(SITE.w * 0.45),
        y: SITE.y + 8,
        w: Math.round(SITE.w * 0.53),
        h: Math.round(SITE.h * 0.48),
        label: 'PHASE 2 CONSTRUCTION — LOT E SITE WORK',
      };
    } else if (cfg.phase === 'phase3') {
      closedZone = {
        x: BUILDING.x - 24,
        y: BUILDING.y - 12,
        w: BUILDING.w + 36,
        h: BUILDING.h + PLAZA.h + 26,
        label: 'PHASE 3 — THE YARDS BUILDING CONSTRUCTION',
      };
    }

    // Exclusion check for building + plaza + rideshare + promenade
    const bldgBox = {
      x: BUILDING.x - 16,
      y: BUILDING.y - 12,
      w: BUILDING.w + 26,
      h: BUILDING.h + PLAZA.h + 18,
    };

    // Gates (entry/exit points on perimeter roads)
    const allGates = [
      { id: 'G1', name: 'W. Front St Gate', x: SITE.x, y: SITE.y + SITE.h * 0.68, dir: 'W', type: 'both' },
      { id: 'G2', name: 'W. 2nd St Gate', x: SITE.x + SITE.w * 0.28, y: SITE.y, dir: 'N', type: 'both' },
      { id: 'G3', name: 'Seaport Dr Gate', x: SITE.x + SITE.w * 0.55, y: SITE.y + SITE.h, dir: 'S', type: 'exit' },
      { id: 'G4', name: 'Reaney St Contraflow', x: SITE.x + SITE.w, y: SITE.y + SITE.h * 0.68, dir: 'E', type: 'exit' },
    ];
    const activeGates = allGates.slice(0, layoutId === 'BASE' ? 2 : cfg.gates);

    const stalls = [];
    const aisles = [];
    const walkways = [];
    const humps = [];
    let rideshareLoop = null;
    let fireLane = null;
    let spine = null;

    // Helper to test rectangle overlap
    function overlaps(ax, ay, aw, ah, b) {
      if (!b) return false;
      return ax < b.x + b.w && ax + aw > b.x && ay < b.y + b.h && ay + ah > b.y;
    }

    const rng = mulberry32(layoutId === 'A' ? 101 : layoutId === 'B' ? 202 : layoutId === 'C' ? 303 : 404);

    if (layoutId === 'A') {
      // ---- LAYOUT A: 90° Perpendicular Grid (Two-Way 24' aisles, 9'×18' stalls) ----
      const stallW = 9 * SCALE;
      const stallH = 18 * SCALE;
      const aisleH = 24 * SCALE;
      const ringW = 24 * SCALE;

      // Perimeter sidewalks
      walkways.push({ x: SITE.x + bioPx, y: SITE.y + SITE.h - bioPx - 10, w: SITE.w - bioPx * 2, h: 10 });
      walkways.push({ x: BUILDING.x - 12, y: BUILDING.y, w: 10, h: BUILDING.h + PLAZA.h });

      const startX = inner.x + ringW;
      const endX = inner.x + inner.w - ringW;
      let curY = inner.y + ringW;

      while (curY + stallH * 2 + aisleH <= inner.y + inner.h - ringW + 6) {
        const aisleY = curY + stallH;
        aisles.push({
          x1: startX - 10,
          y1: aisleY + aisleH / 2,
          x2: endX + 10,
          y2: aisleY + aisleH / 2,
          w: aisleH,
          oneWay: false,
          dir: 0,
        });

        if (cfg.speedHumps) {
          humps.push({ x: startX + 85, y: aisleY + 3, w: 8, h: aisleH - 6 });
          humps.push({ x: endX - 110, y: aisleY + 3, w: 8, h: aisleH - 6 });
        }

        // Top row of double-loaded bay
        for (let sx = startX; sx + stallW <= endX; sx += stallW + 0.6) {
          if (!overlaps(sx, curY, stallW, stallH, bldgBox)) {
            const inClosed = overlaps(sx, curY, stallW, stallH, closedZone);
            stalls.push({
              x: sx, y: curY, w: stallW, h: stallH, angle: 0,
              aisleY: aisleY + aisleH / 2,
              aisleX: sx + stallW / 2,
              ada: false,
              closed: inClosed,
            });
          }
        }
        // Bottom row of double-loaded bay
        const botY = aisleY + aisleH;
        for (let sx = startX; sx + stallW <= endX; sx += stallW + 0.6) {
          if (!overlaps(sx, botY, stallW, stallH, bldgBox)) {
            const inClosed = overlaps(sx, botY, stallW, stallH, closedZone);
            stalls.push({
              x: sx, y: botY, w: stallW, h: stallH, angle: 0,
              aisleY: aisleY + aisleH / 2,
              aisleX: sx + stallW / 2,
              ada: false,
              closed: inClosed,
            });
          }
        }
        curY = botY + stallH + 4;
      }
    } else if (layoutId === 'B') {
      // ---- LAYOUT B: 60° One-Way Angled + 14' Central Pedestrian Spine ----
      const stallPitch = 10.6 * SCALE; // effective width along aisle for 60°
      const stallDepth = 19.5 * SCALE;
      const aisleH = 18 * SCALE; // narrower 18' one-way aisle
      const ringW = 24 * SCALE;

      // Central pedestrian spine running horizontally through mid-lot to Yards Plaza
      const spineY = PLAZA.y + PLAZA.h * 0.42;
      spine = {
        x: inner.x + 12,
        y: spineY,
        w: PLAZA.x - (inner.x + 12) + 8,
        h: Math.round(14 * SCALE),
      };
      walkways.push(spine);
      // Connector walkway down to Seaport Dr / Subaru Park crosswalk
      walkways.push({
        x: PLAZA.x - 14,
        y: spineY,
        w: 14,
        h: SITE.y + SITE.h - bioPx - spineY,
      });
      walkways.push({
        x: SITE.x + bioPx,
        y: SITE.y + SITE.h - bioPx - 12,
        w: SITE.w - bioPx * 2,
        h: 12,
      });

      const startX = inner.x + ringW;
      const endX = inner.x + inner.w - ringW;
      let curY = inner.y + ringW;
      let rowIdx = 0;

      while (curY + stallDepth * 2 + aisleH <= inner.y + inner.h - ringW + 8) {
        const aisleY = curY + stallDepth;
        const dir = rowIdx % 2 === 0 ? 1 : -1; // alternating one-way

        // Skip aisle if right on top of the pedestrian spine
        if (!overlaps(startX, curY, endX - startX, stallDepth * 2 + aisleH, spine)) {
          aisles.push({
            x1: startX - 8,
            y1: aisleY + aisleH / 2,
            x2: endX + 8,
            y2: aisleY + aisleH / 2,
            w: aisleH,
            oneWay: true,
            dir,
          });

          if (cfg.speedHumps) {
            humps.push({ x: startX + 110, y: aisleY + 2, w: 8, h: aisleH - 4 });
            humps.push({ x: endX - 130, y: aisleY + 2, w: 8, h: aisleH - 4 });
          }

          for (let sx = startX; sx + stallPitch <= endX; sx += stallPitch) {
            if (!overlaps(sx, curY, stallPitch, stallDepth, bldgBox) && !overlaps(sx, curY, stallPitch, stallDepth, spine)) {
              stalls.push({
                x: sx, y: curY, w: stallPitch - 1, h: stallDepth, angle: dir > 0 ? 60 : -60,
                aisleY: aisleY + aisleH / 2,
                aisleX: sx + stallPitch / 2,
                ada: false,
                closed: overlaps(sx, curY, stallPitch, stallDepth, closedZone),
              });
            }
            const botY = aisleY + aisleH;
            if (!overlaps(sx, botY, stallPitch, stallDepth, bldgBox) && !overlaps(sx, botY, stallPitch, stallDepth, spine)) {
              stalls.push({
                x: sx, y: botY, w: stallPitch - 1, h: stallDepth, angle: dir > 0 ? -60 : 60,
                aisleY: aisleY + aisleH / 2,
                aisleX: sx + stallPitch / 2,
                ada: false,
                closed: overlaps(sx, botY, stallPitch, stallDepth, closedZone),
              });
            }
          }
          curY = aisleY + aisleH + stallDepth + 4;
          rowIdx++;
        } else {
          curY = spine.y + spine.h + 8;
        }
      }
    } else if (layoutId === 'C') {
      // ---- LAYOUT C: Stadium-Aligned Vertical Bays + Rideshare Loop + 20' Fire Lane ----
      const stallW = 18 * SCALE; // horizontal depth
      const stallH = 9 * SCALE;  // vertical width
      const aisleW = 23 * SCALE;
      const ringW = 24 * SCALE;

      // Dedicated Rideshare / ADA Drop-off Loop along west/south side of Yards Plaza
      rideshareLoop = {
        x: PLAZA.x - 42,
        y: PLAZA.y - 10,
        w: 36,
        h: PLAZA.h + 20,
      };

      // Dedicated 20' Fire / Emergency Lane along north & east frontage
      fireLane = {
        x: inner.x + 6,
        y: inner.y + 4,
        w: inner.w - 12,
        h: Math.round(20 * SCALE),
      };

      // Perimeter & stadium walkway
      walkways.push({ x: SITE.x + bioPx, y: SITE.y + SITE.h - bioPx - 12, w: SITE.w - bioPx * 2, h: 12 });
      walkways.push({ x: PLAZA.x - 10, y: BUILDING.y, w: 10, h: SITE.y + SITE.h - bioPx - BUILDING.y });

      const startY = inner.y + ringW + 16;
      const endY = inner.y + inner.h - ringW;
      let curX = inner.x + ringW;
      let colIdx = 0;

      while (curX + stallW * 2 + aisleW <= inner.x + inner.w - ringW + 10) {
        const aisleX = curX + stallW;
        aisles.push({
          x1: aisleX + aisleW / 2,
          y1: startY - 8,
          x2: aisleX + aisleW / 2,
          y2: endY + 8,
          w: aisleW,
          oneWay: false,
          vertical: true,
          dir: 0,
        });

        // Landscaped pedestrian finger every 2nd bay
        if (colIdx > 0) {
          walkways.push({ x: curX - 8, y: startY, w: 7, h: endY - startY });
        }

        if (cfg.speedHumps) {
          humps.push({ x: aisleX + 2, y: endY - 70, w: aisleW - 4, h: 8 });
        }

        for (let sy = startY; sy + stallH <= endY; sy += stallH + 0.6) {
          if (!overlaps(curX, sy, stallW, stallH, bldgBox) && !overlaps(curX, sy, stallW, stallH, rideshareLoop)) {
            stalls.push({
              x: curX, y: sy, w: stallW, h: stallH, angle: 90,
              aisleX: aisleX + aisleW / 2,
              aisleY: sy + stallH / 2,
              ada: false,
              closed: overlaps(curX, sy, stallW, stallH, closedZone),
            });
          }
          const rightX = aisleX + aisleW;
          if (!overlaps(rightX, sy, stallW, stallH, bldgBox) && !overlaps(rightX, sy, stallW, stallH, rideshareLoop)) {
            stalls.push({
              x: rightX, y: sy, w: stallW, h: stallH, angle: 90,
              aisleX: aisleX + aisleW / 2,
              aisleY: sy + stallH / 2,
              ada: false,
              closed: overlaps(rightX, sy, stallW, stallH, closedZone),
            });
          }
        }
        curX = aisleX + aisleW + stallW + 12;
        colIdx++;
      }
    } else {
      // ---- BASELINE: Existing Unstructured Gravel Lot ----
      // Informal, loosely packed rows with wide irregular aisles & no sidewalks/ADA
      const stallW = 11.5 * SCALE;
      const stallH = 20 * SCALE;
      const aisleH = 34 * SCALE;
      let curY = SITE.y + 38;
      while (curY + stallH * 2 + aisleH <= SITE.y + SITE.h - 24) {
        const aisleY = curY + stallH;
        aisles.push({
          x1: SITE.x + 28,
          y1: aisleY + aisleH / 2,
          x2: SITE.x + SITE.w - 28,
          y2: aisleY + aisleH / 2,
          w: aisleH,
          oneWay: false,
          dir: 0,
        });
        for (let sx = SITE.x + 36; sx + stallW <= SITE.x + SITE.w - 36; sx += stallW + 3.5) {
          // Existing lot has no Yards building yet, but has rough gravel depressions/unused corners
          if (rng() > 0.14) {
            const jitterX = (rng() - 0.5) * 3;
            const jitterY = (rng() - 0.5) * 3;
            stalls.push({
              x: sx + jitterX,
              y: curY + jitterY,
              w: stallW - 2,
              h: stallH - 2,
              angle: 0,
              aisleY: aisleY + aisleH / 2,
              aisleX: sx + stallW / 2,
              ada: false,
              closed: overlaps(sx, curY, stallW, stallH, closedZone),
            });
          }
          const botY = aisleY + aisleH;
          if (rng() > 0.14) {
            stalls.push({
              x: sx + (rng() - 0.5) * 3,
              y: botY + (rng() - 0.5) * 3,
              w: stallW - 2,
              h: stallH - 2,
              angle: 0,
              aisleY: aisleY + aisleH / 2,
              aisleX: sx + stallW / 2,
              ada: false,
              closed: overlaps(sx, botY, stallW, stallH, closedZone),
            });
          }
        }
        curY = aisleY + aisleH + stallH + 8;
      }
    }

    // Assign ADA stalls closest to The Yards / Subaru Park entrance (2010 ADA Standards: >= 2% for 501-1000 stalls)
    const openStalls = stalls.filter(s => !s.closed);
    const totalOpen = openStalls.length;
    const reqAda = layoutId === 'BASE' ? 0 : Math.max(12, Math.ceil(totalOpen * 0.025));

    if (layoutId !== 'BASE' && openStalls.length > 0) {
      const sortedByDist = [...openStalls].sort((a, b) => {
        const da = Math.hypot(a.x - YARDS_DOOR.x, a.y - YARDS_DOOR.y);
        const db = Math.hypot(b.x - YARDS_DOOR.x, b.y - YARDS_DOOR.y);
        return da - db;
      });
      for (let i = 0; i < Math.min(reqAda, sortedByDist.length); i++) {
        sortedByDist[i].ada = true;
      }
    }

    // Compute geometric metrics
    const adaCount = openStalls.filter(s => s.ada).length;
    const adaCompliant = layoutId !== 'BASE' && adaCount >= Math.ceil(totalOpen * 0.02);

    // Average walk distance from open stalls to Subaru Park gate (ft)
    let sumWalkFt = 0;
    let maxWalkFt = 0;
    for (const s of openStalls) {
      // Manhattan-like walk distance scaled to feet
      const dFt = (Math.abs(s.x - SUBARU_GATE.x) + Math.abs(s.y - SUBARU_GATE.y)) / SCALE * 0.85;
      sumWalkFt += dFt;
      if (dFt > maxWalkFt) maxWalkFt = dFt;
    }
    const avgWalkFt = totalOpen > 0 ? Math.round(sumWalkFt / totalOpen) : 0;

    // Green / Stormwater BMP area (sq ft)
    const perimLenFt = 2 * (SITE_FT_W + SITE_FT_H);
    const greenSqFt = layoutId === 'BASE'
      ? Math.round(SITE_TOTAL_SQFT * 0.088) // 8.8% existing grass from report Fig 8
      : Math.round(perimLenFt * bioFt + (layoutId === 'C' ? 14500 : layoutId === 'B' ? 6800 : 2500));

    const impervSqFt = layoutId === 'BASE'
      ? Math.round(SITE_TOTAL_SQFT * 0.298) // 29.8% existing impervious + 61.4% gravel
      : Math.max(80000, SITE_TOTAL_SQFT - greenSqFt);
    const impervPct = Math.round((impervSqFt / SITE_TOTAL_SQFT) * 100);

    // Fire / Emergency Access clearance
    const firePass = layoutId === 'C' ? 'PASS (Dedicated 20\' Lane)' : layoutId === 'B' ? 'PASS (24\' Ring Road)' : layoutId === 'A' ? 'MARGINAL (Shared Aisles)' : 'FAIL (Unstructured)';

    // Estimated Paving, ADA, Safety & Bioswale Cost ($M, calibrated to Report Table 4: $5.0M-$6.5M paving + $0.4M-$0.5M ADA + bioswale share)
    let costM = 0;
    if (layoutId === 'BASE') {
      costM = 0.0;
    } else {
      const basePaving = layoutId === 'A' ? 5.25 : layoutId === 'B' ? 5.65 : 5.55;
      const adaWalkCost = layoutId === 'A' ? 0.42 : layoutId === 'B' ? 0.54 : 0.50;
      const humpCost = cfg.speedHumps ? 0.08 : 0;
      const gateCost = (cfg.gates - 2) * 0.14;
      const bioCost = (bioFt / 24) * 0.65 + (layoutId === 'C' ? 0.28 : 0);
      costM = +(basePaving + adaWalkCost + humpCost + gateCost + bioCost).toFixed(2);
    }

    // Average unprotected aisle crossings per pedestrian trip
    const avgCrossings = layoutId === 'BASE' ? 4.8 : layoutId === 'A' ? 3.2 : layoutId === 'B' ? 0.8 : 1.1;

    // Internal vehicle speed in pedestrian zones (mph)
    let internalMph = layoutId === 'BASE' ? 14 : layoutId === 'B' ? 12 : 14;
    if (cfg.speedHumps && layoutId !== 'BASE') internalMph = Math.max(7.5, internalMph - 5.5);
    if (cfg.weather === 'rain') internalMph = +(internalMph * 0.82).toFixed(1);

    return {
      layoutId,
      inner,
      bioPx,
      bioFt,
      stalls,
      openStalls,
      totalOpen,
      adaCount,
      adaCompliant,
      aisles,
      walkways,
      humps,
      activeGates,
      closedZone,
      rideshareLoop,
      fireLane,
      spine,
      avgWalkFt,
      maxWalkFt: Math.round(maxWalkFt),
      greenSqFt,
      impervPct,
      firePass,
      costM,
      avgCrossings,
      internalMph,
    };
  }

  // ---- Analytical + Micro-Sim Physics Model (shared by live view and deterministic benchmark) ----
  function computeThroughputMetrics(g, cfg) {
    const carsTarget = Math.max(10, Math.round(g.totalOpen * (cfg.occupancyPct / 100)));

    // Per-lane gate discharge rate (vehicles per minute) grounded in HCM/ITE parking exit rates
    // Base ~7.8 veh/min/lane (468 veh/hr), modified by layout flow, TCOs, weather, and pedestrian surge
    let laneExitVpm = 7.6;
    if (g.layoutId === 'B') laneExitVpm *= 1.18; // one-way 60° eliminates opposing deadlocks
    if (g.layoutId === 'C') laneExitVpm *= 1.07; // aligned bays + rideshare separation
    if (g.layoutId === 'A') laneExitVpm *= 0.88; // two-way aisle friction
    if (g.layoutId === 'BASE') laneExitVpm *= 0.62; // gravel chaos, no marked aisles

    if (cfg.tco && g.layoutId !== 'BASE') laneExitVpm *= 1.24; // officers batch crosswalks & merges
    if (cfg.speedHumps && g.layoutId !== 'BASE') laneExitVpm *= 0.96; // minor internal slowdown
    if (cfg.weather === 'rain') laneExitVpm *= 0.80;
    else if (cfg.weather === 'night') laneExitVpm *= 0.94;

    // Effective exit lanes (diminishing returns beyond 2 gates due to Seaport Dr / W. Front St arterial merge)
    const effectiveExitLanes = g.activeGates.length === 2 ? 1.85 : g.activeGates.length === 3 ? 2.55 : 3.10;
    const totalExitVpm = laneExitVpm * effectiveExitLanes;

    // Effect of fans lingering at The Yards (%): reduces initial peak wave by flattening demand
    const lingerFrac = g.layoutId === 'BASE' ? 0 : cfg.yardsSplitPct / 100;
    const immediateCars = carsTarget * (1 - lingerFrac);
    const delayedCars = carsTarget * lingerFrac;

    // Post-match exit times (minutes)
    // Immediate wave leaves under pedestrian-surge friction; delayed wave leaves smoothly 20-35 min later
    const pedSurgePenalty = g.layoutId === 'B' ? 1.04 : g.layoutId === 'C' ? 1.08 : g.layoutId === 'A' ? 1.22 : 1.38;
    const wave1Min = (immediateCars / totalExitVpm) * pedSurgePenalty + 3.5; // +3.5 min walk from stadium
    const exit90Min = +(Math.min(wave1Min * 0.92, (carsTarget * 0.90) / totalExitVpm * (1 + (pedSurgePenalty - 1) * (1 - lingerFrac)) + 3.5)).toFixed(1);
    const exit100Min = +(Math.max(wave1Min, delayedCars > 0 ? Math.max(wave1Min + 4, 24 + (delayedCars / (totalExitVpm * 1.15))) : wave1Min + 2.5)).toFixed(1);

    // Pre-match fill time (minutes) — arrivals are naturally spread over 45–75 min before kickoff,
    // constrained by entry gate capacity & stall search time (60° angled faster to find/park than 90° or gravel)
    const searchFactor = g.layoutId === 'B' ? 0.90 : g.layoutId === 'C' ? 0.96 : g.layoutId === 'A' ? 1.05 : 1.38;
    const entryVpm = totalExitVpm * 1.08 / searchFactor;
    const fillMin = +((carsTarget / entryVpm) + 4.0).toFixed(1);

    // Peak queue spillback onto surrounding streets (vehicles)
    const arrivalPeakVpm = (carsTarget / 32); // peak 32-min pre-match arrival surge
    const spillback = Math.max(0, Math.round((arrivalPeakVpm - entryVpm * 0.78) * 6.5));

    // Expected Vehicle-Pedestrian Conflict Rate (exposures per 100 fan trips)
    let conflictRate = g.avgCrossings * 3.4;
    if (g.layoutId === 'B') conflictRate *= 0.48; // dedicated curbed promenade
    if (g.layoutId === 'C') conflictRate *= 0.58; // aligned bays + fingers
    if (g.layoutId === 'BASE') conflictRate *= 1.65; // no walkways/lighting
    if (cfg.speedHumps && g.layoutId !== 'BASE') conflictRate *= 0.68;
    if (cfg.tco && g.layoutId !== 'BASE') conflictRate *= 0.72;
    if (cfg.weather === 'rain') conflictRate *= 1.45;
    else if (cfg.weather === 'night') conflictRate *= (g.layoutId === 'BASE' ? 1.55 : 1.10);
    conflictRate *= (0.75 + 0.25 * (cfg.occupancyPct / 100));
    conflictRate *= (1 - lingerFrac * 0.35); // staggered crowds reduce peak exposure
    conflictRate = +Math.max(0.4, conflictRate).toFixed(1);

    // Composite Safety Index (0–100)
    let safetyScore = 100 - conflictRate * 4.2;
    if (!g.adaCompliant) safetyScore -= 14;
    if (g.firePass.startsWith('FAIL')) safetyScore -= 18;
    else if (g.firePass.startsWith('MARGINAL')) safetyScore -= 6;
    if (g.internalMph > 12) safetyScore -= 6;
    safetyScore = Math.max(12, Math.min(99, Math.round(safetyScore)));

    // Minimum capacity retained across Phases 1–3
    const p1 = buildLayoutGeometry(g.layoutId, { ...cfg, phase: 'phase1' }).totalOpen;
    const p2 = buildLayoutGeometry(g.layoutId, { ...cfg, phase: 'phase2' }).totalOpen;
    const p3 = buildLayoutGeometry(g.layoutId, { ...cfg, phase: 'phase3' }).totalOpen;
    const minPhaseCap = Math.min(p1, p2, p3);

    // Subscores (0–100) for Stakeholder Weighted Total
    const capScore = Math.min(100, Math.round((g.totalOpen / 740) * 100));
    const flowScore = Math.max(10, Math.min(100, Math.round(100 - ((exit90Min - 16) * 2.1) - (fillMin - 18) * 1.1)));
    const greenCostScore = g.layoutId === 'BASE'
      ? 25
      : Math.max(15, Math.min(100, Math.round((g.greenSqFt / 42000) * 62 + (6.8 - g.costM) * 18)));

    const w = cfg.weights;
    const wSum = Math.max(1, w.safety + w.capacity + w.flow + w.green);
    const overallScore = Math.round(
      (safetyScore * w.safety + capScore * w.capacity + flowScore * w.flow + greenCostScore * w.green) / wSum
    );

    return {
      carsTarget,
      totalExitVpm,
      entryVpm,
      exit90Min,
      exit100Min,
      fillMin,
      spillback,
      conflictRate,
      safetyScore,
      minPhaseCap,
      p1, p2, p3,
      overallScore,
    };
  }

  // ---- Initialize Live Simulation Agents ----
  function resetSimulation() {
    geom = buildLayoutGeometry(state.layoutId, state);
    const metrics = computeThroughputMetrics(geom, state);

    simTimeSec = 0;
    cars = [];
    peds = [];
    conflicts = [];
    totalConflictsLogged = 0;
    totalPedTrips = 0;
    peakQueueSpillback = 0;
    completedCars = 0;
    timeTo90Min = null;
    timeTo100Min = null;
    spawnAccum = 0;

    targetCarCount = metrics.carsTarget;

    // Shuffle open stalls deterministically for occupancy assignment
    const rng = mulberry32(999 + state.occupancyPct);
    const pool = [...geom.openStalls];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const chosenStalls = pool.slice(0, targetCarCount);

    // Visual agent cap for smooth 60fps clarity while preserving exact statistical scaling
    // Every stall is drawn as occupied/empty; moving cars represent actual departing/arriving vehicles
    if (state.mode === 'exit') {
      const lingerFrac = state.layoutId === 'BASE' ? 0 : state.yardsSplitPct / 100;
      chosenStalls.forEach((stall, idx) => {
        const lingers = rng() < lingerFrac;
        // Release time in simulated seconds
        const releaseSec = lingers
          ? 700 + rng() * 900
          : 40 + rng() * Math.max(240, metrics.exit90Min * 42);
        const gate = geom.activeGates[idx % geom.activeGates.length];
        cars.push({
          id: idx,
          stall,
          x: stall.x + stall.w / 2,
          y: stall.y + stall.h / 2,
          vx: 0,
          vy: 0,
          state: 'parked', // parked | backing | aisle | ring | exited
          releaseSec,
          lingers,
          gate,
          color: stall.ada ? '#60a5fa' : '#38bdf8',
          speedPx: (geom.internalMph * 1.467) * SCALE * 0.42, // visual px/sec scaled cleanly
        });
      });

      // Spawn initial pedestrian wave streaming out of Subaru Park toward cars / The Yards
      const initialPeds = Math.min(85, Math.max(20, Math.round(targetCarCount * 0.14)));
      for (let i = 0; i < initialPeds; i++) {
        spawnPedestrian(rng, true);
      }
    } else {
      // Pre-match fill mode: cars arrive from gates and fill chosenStalls
      chosenStalls.forEach((stall, idx) => {
        const arrivalSec = rng() * Math.max(180, metrics.fillMin * 48);
        const gate = geom.activeGates[idx % geom.activeGates.length];
        cars.push({
          id: idx,
          stall,
          x: gate.x,
          y: gate.y,
          vx: 0,
          vy: 0,
          state: 'waiting', // waiting | ring | aisle | parked
          arrivalSec,
          gate,
          color: stall.ada ? '#60a5fa' : '#38bdf8',
          speedPx: (geom.internalMph * 1.467) * SCALE * 0.42,
        });
      });
    }

    updateStaticUI(geom, metrics);
  }

  function spawnPedestrian(rng, fromStadium) {
    if (!geom || geom.openStalls.length === 0) return;
    const stall = geom.openStalls[Math.floor(rng() * geom.openStalls.length)];
    const lingers = state.layoutId !== 'BASE' && rng() < (state.yardsSplitPct / 100);

    let start, end, waypoints = [];
    if (fromStadium) {
      start = { x: SUBARU_GATE.x + (rng() - 0.5) * 40, y: SUBARU_GATE.y - 6 };
      if (lingers) {
        end = { x: YARDS_DOOR.x + (rng() - 0.5) * 24, y: YARDS_DOOR.y + (rng() - 0.5) * 18 };
      } else {
        end = { x: stall.x + stall.w / 2, y: stall.y + stall.h / 2 };
      }
    } else {
      start = { x: stall.x + stall.w / 2, y: stall.y + stall.h / 2 };
      end = lingers
        ? { x: YARDS_DOOR.x + (rng() - 0.5) * 20, y: YARDS_DOOR.y + (rng() - 0.5) * 16 }
        : { x: SUBARU_GATE.x + (rng() - 0.5) * 40, y: SUBARU_GATE.y - 6 };
    }

    // Layout B uses the central pedestrian promenade!
    if (state.layoutId === 'B' && geom.spine && !lingers) {
      const spineEntry = { x: geom.spine.x + geom.spine.w - 6, y: geom.spine.y + geom.spine.h / 2 };
      const spineDrop = { x: Math.max(geom.spine.x + 8, Math.min(geom.spine.x + geom.spine.w - 8, stall.x)), y: geom.spine.y + geom.spine.h / 2 };
      waypoints = fromStadium ? [spineEntry, spineDrop, end] : [spineDrop, spineEntry, end];
    } else if (state.layoutId === 'C' && !lingers) {
      // Layout C fans walk along vertical fingers to south sidewalk
      const southWalk = { x: stall.x, y: SITE.y + SITE.h - geom.bioPx - 6 };
      waypoints = fromStadium ? [southWalk, end] : [southWalk, end];
    } else {
      // Layout A & Gravel: fans cut more directly across aisles
      waypoints = [end];
    }

    peds.push({
      x: start.x,
      y: start.y,
      waypoints,
      wpIdx: 0,
      speed: (3.6 + rng() * 1.1) * SCALE, // ~4.2 ft/s walk speed
      inProtectedZone: state.layoutId === 'B',
      cooldown: 0,
    });
    totalPedTrips++;
  }

  // ---- Step Simulation ----
  function stepSimulation(dtSec) {
    if (!geom) return;
    const metrics = computeThroughputMetrics(geom, state);
    simTimeSec += dtSec;

    const ringInset = geom.bioPx + 22;
    const ringL = SITE.x + ringInset;
    const ringR = SITE.x + SITE.w - ringInset;
    const ringT = SITE.y + ringInset;
    const ringB = SITE.y + SITE.h - ringInset;

    // Dynamic gate rate limiter
    const maxMoving = Math.min(75, Math.max(18, geom.activeGates.length * 16));
    let movingCount = 0;
    let queuedCount = 0;

    for (const c of cars) {
      if (c.state === 'aisle' || c.state === 'ring' || c.state === 'backing') movingCount++;
    }

    const rng = mulberry32(Math.floor(simTimeSec * 10) + 17);

    if (state.mode === 'exit') {
      for (const c of cars) {
        if (c.state === 'exited') continue;

        if (c.state === 'parked') {
          if (simTimeSec >= c.releaseSec) {
            if (movingCount < maxMoving) {
              c.state = 'backing';
              movingCount++;
            } else {
              queuedCount++;
            }
          }
          continue;
        }

        // Move toward target point
        let tx = c.x, ty = c.y;
        if (c.state === 'backing') {
          tx = c.stall.aisleX;
          ty = c.stall.aisleY;
          if (moveToward(c, tx, ty, c.speedPx * 0.55 * dtSec)) {
            c.state = 'aisle';
          }
        } else if (c.state === 'aisle') {
          // Drive to nearest ring road edge aligned with gate
          if (geom.layoutId === 'C') {
            tx = c.stall.aisleX;
            ty = c.gate.y > SITE.y + SITE.h / 2 ? ringB : ringT;
          } else {
            tx = c.gate.x < SITE.x + SITE.w / 2 ? ringL : ringR;
            ty = c.stall.aisleY;
          }
          if (moveToward(c, tx, ty, c.speedPx * dtSec)) {
            c.state = 'ring';
          }
        } else if (c.state === 'ring') {
          tx = c.gate.x;
          ty = c.gate.y;
          if (moveToward(c, tx, ty, c.speedPx * 1.15 * dtSec)) {
            c.state = 'exited';
            completedCars++;
          }
        }
      }

      // Periodically spawn post-match pedestrians while lot is still >15% full
      const remaining = targetCarCount - completedCars;
      if (remaining > targetCarCount * 0.12 && peds.length < 70) {
        spawnAccum += dtSec * 0.55;
        while (spawnAccum >= 1) {
          spawnPedestrian(rng, true);
          spawnAccum -= 1;
        }
      }
    } else {
      // Pre-match fill mode
      for (const c of cars) {
        if (c.state === 'parked') continue;

        if (c.state === 'waiting') {
          if (simTimeSec >= c.arrivalSec) {
            if (movingCount < maxMoving) {
              c.state = 'ring';
              movingCount++;
            } else {
              queuedCount++;
            }
          }
          continue;
        }

        if (c.state === 'ring') {
          const tx = geom.layoutId === 'C' ? c.stall.aisleX : (c.gate.x < SITE.x + SITE.w / 2 ? ringL : ringR);
          const ty = geom.layoutId === 'C' ? (c.gate.y > SITE.y + SITE.h / 2 ? ringB : ringT) : c.stall.aisleY;
          if (moveToward(c, tx, ty, c.speedPx * 1.1 * dtSec)) {
            c.state = 'aisle';
          }
        } else if (c.state === 'aisle') {
          if (moveToward(c, c.stall.x + c.stall.w / 2, c.stall.y + c.stall.h / 2, c.speedPx * 0.9 * dtSec)) {
            c.state = 'parked';
            completedCars++;
            if (peds.length < 75 && rng() < 0.45) {
              spawnPedestrian(rng, false);
            }
          }
        }
      }
    }

    if (queuedCount > peakQueueSpillback) peakQueueSpillback = queuedCount;

    // Step pedestrians & check vehicle-pedestrian conflict exposure
    const conflictRadius = (state.weather === 'rain' ? 17 : 12) * (state.speedHumps && state.layoutId !== 'BASE' ? 0.78 : 1.0);
    for (let i = peds.length - 1; i >= 0; i--) {
      const p = peds[i];
      if (p.cooldown > 0) p.cooldown -= dtSec;
      const wp = p.waypoints[p.wpIdx];
      if (moveToward(p, wp.x, wp.y, p.speed * dtSec)) {
        p.wpIdx++;
        if (p.wpIdx >= p.waypoints.length) {
          peds.splice(i, 1);
          continue;
        }
      }

      // Check proximity to active moving vehicles (skip if inside Layout B curbed spine)
      const onSpine = geom.spine && p.x >= geom.spine.x && p.x <= geom.spine.x + geom.spine.w && p.y >= geom.spine.y - 3 && p.y <= geom.spine.y + geom.spine.h + 3;
      if (!onSpine && p.cooldown <= 0) {
        for (const c of cars) {
          if (c.state === 'aisle' || c.state === 'ring' || c.state === 'backing') {
            const dist = Math.hypot(c.x - p.x, c.y - p.y);
            if (dist < conflictRadius) {
              // TCOs & good visibility mitigate a share of conflicts
              const prob = (state.tco && state.layoutId !== 'BASE' ? 0.55 : 0.9) * (state.layoutId === 'C' ? 0.72 : 1.0);
              if (rng() < prob) {
                totalConflictsLogged++;
                conflicts.push({ x: p.x, y: p.y, age: 0 });
                if (conflicts.length > 90) conflicts.shift();
              }
              p.cooldown = 18;
              break;
            }
          }
        }
      }
    }

    // Age conflict markers
    for (const cf of conflicts) cf.age += dtSec;

    // Record 90% & 100% milestones
    const pctDone = targetCarCount > 0 ? completedCars / targetCarCount : 1;
    if (timeTo90Min === null && pctDone >= 0.90) {
      timeTo90Min = +(simTimeSec / 60).toFixed(1);
    }
    if (timeTo100Min === null && pctDone >= 0.995) {
      timeTo100Min = +(simTimeSec / 60).toFixed(1);
    }

    updateLiveCounters(metrics, queuedCount, pctDone);
  }

  function moveToward(obj, tx, ty, step) {
    const dx = tx - obj.x;
    const dy = ty - obj.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= step || dist < 0.5) {
      obj.x = tx;
      obj.y = ty;
      return true;
    }
    obj.x += (dx / dist) * step;
    obj.y += (dy / dist) * step;
    obj.vx = dx / dist;
    obj.vy = dy / dist;
    return false;
  }

  // ---- Canvas Renderer ----
  const canvas = document.getElementById('simCanvas');
  const ctx = canvas.getContext('2d');

  function render() {
    if (!geom) return;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // 1. Background & Surrounding Roads
    ctx.fillStyle = state.weather === 'night' ? '#070d19' : '#0f172a';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Roadways around Lots E & G
    ctx.fillStyle = '#1e293b';
    // W. 2nd St (North)
    ctx.fillRect(40, 14, CANVAS_W - 80, 40);
    // Seaport Dr (South)
    ctx.fillRect(40, SITE.y + SITE.h + 6, CANVAS_W - 80, 44);
    // W. Front St / Jeffrey St (West)
    ctx.fillRect(44, 14, 58, CANVAS_H - 28);
    // Reaney St (East)
    ctx.fillRect(SITE.x + SITE.w + 8, 14, 48, CANVAS_H - 28);

    // Road dashed centerlines
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(45, 34); ctx.lineTo(CANVAS_W - 45, 34);
    ctx.moveTo(45, SITE.y + SITE.h + 28); ctx.lineTo(CANVAS_W - 45, SITE.y + SITE.h + 28);
    ctx.stroke();
    ctx.restore();

    // Road labels
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('WEST 2ND STREET (PA-291)', SITE.x + SITE.w * 0.45, 29);
    ctx.fillText('SEAPORT DRIVE', SITE.x + SITE.w * 0.35, SITE.y + SITE.h + 24);

    ctx.save();
    ctx.translate(72, SITE.y + SITE.h * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('W. FRONT ST / JEFFREY ST', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(SITE.x + SITE.w + 34, SITE.y + SITE.h * 0.48);
    ctx.rotate(Math.PI / 2);
    ctx.fillText('REANEY STREET', 0, 0);
    ctx.restore();

    // Commodore Barry Bridge (NE corridor indicator)
    ctx.save();
    ctx.translate(SITE.x + SITE.w + 88, 145);
    ctx.rotate(0.42);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.fillRect(-26, -160, 52, 420);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.strokeRect(-26, -160, 52, 420);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('COMMODORE BARRY BRIDGE (US-322)', -60, 4);
    ctx.restore();

    // Subaru Park Stadium Edge (Bottom-Right)
    const stadX = SITE.x + SITE.w - 260;
    const stadY = SITE.y + SITE.h + 52;
    ctx.fillStyle = '#0c4a6e';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(stadX, stadY, 270, 22, [8, 8, 0, 0]);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SUBARU PARK STADIUM — MAIN FAN GATE', stadX + 135, stadY + 15);

    // 2. Site Parcel Surface
    if (geom.layoutId === 'BASE') {
      // Unpaved gravel
      ctx.fillStyle = '#57534e';
      ctx.fillRect(SITE.x, SITE.y, SITE.w, SITE.h);
      // Existing 8.8% grass edge
      ctx.fillStyle = '#15803d';
      ctx.fillRect(SITE.x, SITE.y, 14, SITE.h);
      ctx.fillRect(SITE.x, SITE.y + SITE.h - 14, SITE.w, 14);
    } else {
      // Perimeter green bioswale / rain garden ring
      if (geom.bioPx > 0) {
        ctx.fillStyle = '#15803d';
        ctx.fillRect(SITE.x, SITE.y, SITE.w, SITE.h);
      }
      // Asphalt lot inside bioswale
      ctx.fillStyle = '#263244';
      ctx.fillRect(SITE.x + geom.bioPx, SITE.y + geom.bioPx, SITE.w - geom.bioPx * 2, SITE.h - geom.bioPx * 2);
    }

    // Site border
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(SITE.x, SITE.y, SITE.w, SITE.h);

    // Optional PennDOT Leased Parcel Overlay (~2 acres SW edge, Fig 5)
    if (state.showLeased) {
      ctx.save();
      ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      const lw = Math.round(SITE.w * 0.34);
      const lh = Math.round(SITE.h * 0.72);
      ctx.fillRect(SITE.x + 2, SITE.y + SITE.h - lh - 2, lw, lh);
      ctx.strokeRect(SITE.x + 2, SITE.y + SITE.h - lh - 2, lw, lh);
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('PENNDOT / LEASED PARCELS (~2 AC · $72k/YR)', SITE.x + 10, SITE.y + SITE.h - lh + 16);
      ctx.restore();
    }

    // 3. Dedicated Fire Lane (Layout C) & Rideshare Loop
    if (geom.fireLane) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.18)';
      ctx.fillRect(geom.fireLane.x, geom.fireLane.y, geom.fireLane.w, geom.fireLane.h);
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 9.5px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('20\' DEDICATED FIRE / EMERGENCY LANE', geom.fireLane.x + 12, geom.fireLane.y + 14);
    }

    if (geom.rideshareLoop) {
      ctx.fillStyle = 'rgba(167, 139, 250, 0.25)';
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 1.5;
      ctx.fillRect(geom.rideshareLoop.x, geom.rideshareLoop.y, geom.rideshareLoop.w, geom.rideshareLoop.h);
      ctx.strokeRect(geom.rideshareLoop.x, geom.rideshareLoop.y, geom.rideshareLoop.w, geom.rideshareLoop.h);
      ctx.save();
      ctx.translate(geom.rideshareLoop.x + 18, geom.rideshareLoop.y + geom.rideshareLoop.h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = '#ddd6fe';
      ctx.font = 'bold 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('RIDESHARE / ADA LOOP', 0, 3);
      ctx.restore();
    }

    // 4. Walkways & Pedestrian Spine
    ctx.fillStyle = '#cbd5e1';
    for (const w of geom.walkways) {
      ctx.fillRect(w.x, w.y, w.w, w.h);
    }
    if (geom.spine) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(geom.spine.x, geom.spine.y, geom.spine.w, geom.spine.h);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('CURBED CENTRAL PEDESTRIAN SPINE (14\' ADA PROMENADE)', geom.spine.x + geom.spine.w / 2, geom.spine.y + 11);
    }

    // 5. One-Way Aisle Directional Arrows (Layout B)
    if (geom.layoutId === 'B') {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      for (const a of geom.aisles) {
        const arrow = a.dir > 0 ? '→' : '←';
        for (let ax = a.x1 + 55; ax < a.x2 - 40; ax += 95) {
          ctx.fillText(arrow, ax, a.y1 + 4);
        }
      }
    }

    // 6. Parking Stalls
    for (const s of geom.stalls) {
      if (s.closed) continue;
      if (geom.layoutId === 'BASE') {
        ctx.strokeStyle = 'rgba(214, 211, 209, 0.14)';
        ctx.strokeRect(s.x, s.y, s.w, s.h);
      } else {
        if (s.ada) {
          ctx.fillStyle = 'rgba(37, 99, 235, 0.55)';
          ctx.fillRect(s.x, s.y, s.w, s.h);
        }
        ctx.strokeStyle = s.ada ? '#93c5fd' : 'rgba(226, 232, 240, 0.32)';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(s.x, s.y, s.w, s.h);
      }
    }

    // 7. Speed Humps
    ctx.fillStyle = '#f59e0b';
    for (const h of geom.humps) {
      ctx.fillRect(h.x, h.y, h.w, h.h);
    }

    // 8. The Yards Entertainment Facility & Outdoor Plaza (if not Existing Gravel)
    if (geom.layoutId !== 'BASE') {
      // Outdoor Seating Plaza
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.2;
      ctx.fillRect(PLAZA.x, PLAZA.y, PLAZA.w, PLAZA.h);
      ctx.strokeRect(PLAZA.x, PLAZA.y, PLAZA.w, PLAZA.h);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('OUTDOOR SEATING PLAZA', PLAZA.x + PLAZA.w / 2, PLAZA.y + PLAZA.h / 2 - 4);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillText('20,000 sq ft', PLAZA.x + PLAZA.w / 2, PLAZA.y + PLAZA.h / 2 + 10);

      // Main Building (Brick & Glass motif)
      ctx.fillStyle = '#7c2d12';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.fillRect(BUILDING.x, BUILDING.y, BUILDING.w, BUILDING.h);
      ctx.strokeRect(BUILDING.x, BUILDING.y, BUILDING.w, BUILDING.h);

      // Glass SE/SW facade accent line
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(BUILDING.x, BUILDING.y + BUILDING.h);
      ctx.lineTo(BUILDING.x + BUILDING.w, BUILDING.y + BUILDING.h);
      ctx.stroke();

      ctx.fillStyle = '#fef3c7';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText('THE YARDS FACILITY', BUILDING.x + BUILDING.w / 2, BUILDING.y + BUILDING.h / 2 - 6);
      ctx.fillStyle = '#fed7aa';
      ctx.font = '10.5px system-ui, sans-serif';
      ctx.fillText('46,000 sq ft (Lot E)', BUILDING.x + BUILDING.w / 2, BUILDING.y + BUILDING.h / 2 + 10);
    } else {
      // Single existing storm drain marker
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(SITE.x + 120, SITE.y + SITE.h - 90, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '10px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('1 Existing Storm Drain (Unverified)', SITE.x + 132, SITE.y + SITE.h - 86);
    }

    // 9. Active Gates & TCO Markers
    for (const gate of geom.activeGates) {
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(gate.x, gate.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (state.tco && geom.layoutId !== 'BASE') {
        ctx.fillStyle = '#facc15';
        ctx.font = 'bold 9px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('TCO', gate.x, gate.y - 10);
      }
    }

    // Marked Crosswalk to Subaru Park
    if (geom.layoutId !== 'BASE') {
      ctx.fillStyle = '#f8fafc';
      for (let cx = SUBARU_GATE.x - 28; cx <= SUBARU_GATE.x + 28; cx += 9) {
        ctx.fillRect(cx, SITE.y + SITE.h + 8, 5, 36);
      }
    }

    // 10. Construction Phase Exclusion Zone Overlay
    if (geom.closedZone) {
      const cz = geom.closedZone;
      ctx.save();
      ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.fillRect(cz.x, cz.y, cz.w, cz.h);
      ctx.strokeRect(cz.x, cz.y, cz.w, cz.h);
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(cz.label, cz.x + cz.w / 2, cz.y + cz.h / 2);
      ctx.restore();
    }

    // 11. Vehicles
    for (const c of cars) {
      if (c.state === 'exited' || c.state === 'waiting') continue;
      const isMoving = c.state === 'aisle' || c.state === 'ring' || c.state === 'backing';
      ctx.fillStyle = isMoving ? '#f97316' : c.color;
      const cw = isMoving ? 7 : 5.5;
      const ch = isMoving ? 7 : 5.5;
      ctx.fillRect(c.x - cw / 2, c.y - ch / 2, cw, ch);
    }

    // 12. Pedestrians
    ctx.fillStyle = '#fde047';
    for (const p of peds) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // 13. Pedestrian-Vehicle Conflict Markers
    if (state.showHeatmap) {
      for (const cf of conflicts) {
        const alpha = Math.max(0.18, 0.85 - cf.age * 0.004);
        ctx.fillStyle = `rgba(239, 68, 68, ${alpha})`;
        ctx.beginPath();
        ctx.arc(cf.x, cf.y, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(254, 202, 202, ${alpha})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // 14. Weather Overlay (Rain streaks / Night vignette)
    if (state.weather === 'rain') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.strokeStyle = 'rgba(147, 197, 253, 0.25)';
      ctx.lineWidth = 1;
      const shift = (performance.now() * 0.15) % 40;
      ctx.beginPath();
      for (let rx = 0; rx < CANVAS_W; rx += 45) {
        for (let ry = -40; ry < CANVAS_H; ry += 55) {
          ctx.moveTo(rx + shift, ry + shift);
          ctx.lineTo(rx + shift - 6, ry + shift + 14);
        }
      }
      ctx.stroke();
    } else if (state.weather === 'night') {
      // Subtle night tint (darker on Gravel baseline due to poor lighting)
      ctx.fillStyle = geom.layoutId === 'BASE' ? 'rgba(2, 6, 23, 0.42)' : 'rgba(2, 6, 23, 0.18)';
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    }

    // North Arrow / Scale Bar
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fillRect(14, CANVAS_H - 44, 118, 30);
    ctx.strokeStyle = '#334155';
    ctx.strokeRect(14, CANVAS_H - 44, 118, 30);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Scale: 100 ft', 22, CANVAS_H - 29);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(22, CANVAS_H - 22, Math.round(100 * SCALE * 0.9), 3);
  }

  // ---- UI Synchronization ----
  function updateStaticUI(g, m) {
    const meta = LAYOUT_META[g.layoutId];
    document.getElementById('lblLayoutName').textContent = meta.name;
    document.getElementById('lblLayoutDesc').textContent = meta.desc;
    document.getElementById('studentPrompt').textContent = meta.prompt;

    // Phase banner
    const pb = document.getElementById('phaseBanner');
    if (g.closedZone) {
      pb.textContent = `${g.closedZone.label} · ${g.totalOpen} usable stalls remaining`;
      pb.classList.remove('hidden');
    } else {
      pb.classList.add('hidden');
    }

    document.getElementById('kpiCapacity').textContent = `${g.totalOpen} stalls`;
    document.getElementById('kpiAda').textContent = `ADA: ${g.adaCount} (${g.adaCompliant ? 'Compliant' : 'Non-compliant'})`;

    document.getElementById('kpiSafety').textContent = `${m.safetyScore} / 100`;
    document.getElementById('kpiConflicts').textContent = `Est. Rate: ${m.conflictRate} / 100 trips`;

    if (state.mode === 'exit') {
      document.getElementById('kpiTimeLabel').textContent = 'Time to Exit (90%)';
      document.getElementById('kpiTime').textContent = `${m.exit90Min} min`;
      document.getElementById('kpiTimeSub').textContent = `Est. 100%: ${m.exit100Min} min`;
      document.getElementById('lblProgress').textContent = 'Post-Match Exit Clearance';
    } else {
      document.getElementById('kpiTimeLabel').textContent = 'Time to Fill';
      document.getElementById('kpiTime').textContent = `${m.fillMin} min`;
      document.getElementById('kpiTimeSub').textContent = `Target: ${m.carsTarget} vehicles`;
      document.getElementById('lblProgress').textContent = 'Pre-Match Lot Fill Progress';
    }

    document.getElementById('kpiWalk').textContent = `${g.avgWalkFt} ft`;
    document.getElementById('kpiCrossings').textContent = `Avg Aisle Crossings: ${g.avgCrossings}`;

    const gradeEl = document.getElementById('overallGrade');
    gradeEl.textContent = `Score: ${m.overallScore}`;
    gradeEl.style.color = m.overallScore >= 75 ? '#4ade80' : m.overallScore >= 55 ? '#fbbf24' : '#f87171';

    // Detailed metrics
    const fireEl = document.getElementById('mFire');
    fireEl.textContent = g.firePass;
    fireEl.className = g.firePass.startsWith('PASS') ? 'badge-pass' : g.firePass.startsWith('MARGINAL') ? 'badge-warn' : 'badge-fail';

    const adaEl = document.getElementById('mAdaPass');
    adaEl.textContent = g.adaCompliant ? `PASS (${g.adaCount})` : `FAIL (${g.adaCount})`;
    adaEl.className = g.adaCompliant ? 'badge-pass' : 'badge-fail';

    document.getElementById('mSpeed').textContent = `${g.internalMph} mph`;
    document.getElementById('mSpillback').textContent = `${m.spillback} veh`;
    document.getElementById('mGreen').textContent = `${g.greenSqFt.toLocaleString()} sq ft`;
    document.getElementById('mImperv').textContent = `${g.impervPct}%`;
    document.getElementById('mCost').textContent = g.layoutId === 'BASE' ? '$0.00M (Existing)' : `$${g.costM.toFixed(2)}M`;
    document.getElementById('mPhaseMin').textContent = `${m.minPhaseCap} stalls`;
  }

  function updateLiveCounters(m, queuedCount, pctDone) {
    const mins = Math.floor(simTimeSec / 60);
    const secs = Math.floor(simTimeSec % 60);
    document.getElementById('simClock').textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    const pct = Math.min(100, Math.round(pctDone * 100));
    document.getElementById('progressBar').style.width = `${pct}%`;
    document.getElementById('valProgress').textContent = `${pct}%`;

    const inLot = state.mode === 'exit' ? Math.max(0, targetCarCount - completedCars) : completedCars;
    document.getElementById('cntCarsInLot').textContent = inLot;
    document.getElementById('cntCarsDone').textContent = completedCars;
    document.getElementById('cntPeds').textContent = peds.length;
    document.getElementById('cntQueue').textContent = Math.max(queuedCount, m.spillback);
    document.getElementById('kpiConflicts').textContent = `Logged: ${totalConflictsLogged} · Rate: ${m.conflictRate}/100`;
  }

  // ---- All-Layout Benchmark Comparison Matrix ----
  function runAllLayoutBenchmark() {
    const ids = ['A', 'B', 'C', 'BASE'];
    const results = ids.map(id => {
      const g = buildLayoutGeometry(id, state);
      const m = computeThroughputMetrics(g, state);
      return { id, g, m };
    });
    lastBenchmark = results;

    const rows = [
      { label: 'Usable Parking Capacity (stalls)', vals: results.map(r => r.g.totalOpen), fmt: v => `${v}`, higherBest: true },
      { label: 'ADA Stalls & 2010 Compliance', vals: results.map(r => r.g.adaCount), fmt: (v, r) => `${v} (${r.g.adaCompliant ? 'PASS' : 'FAIL'})`, higherBest: true },
      { label: 'Min. Stalls Retained (Phases 1–3)', vals: results.map(r => r.m.minPhaseCap), fmt: v => `${v}`, higherBest: true },
      { label: 'Time to Fill — Pre-Match (min)', vals: results.map(r => r.m.fillMin), fmt: v => `${v} min`, higherBest: false },
      { label: 'Time to Exit 90% — Post-Match (min)', vals: results.map(r => r.m.exit90Min), fmt: v => `${v} min`, higherBest: false },
      { label: 'Time to Exit 100% — Full Clear (min)', vals: results.map(r => r.m.exit100Min), fmt: v => `${v} min`, higherBest: false },
      { label: 'Peak Street Queue Spillback (veh)', vals: results.map(r => r.m.spillback), fmt: v => `${v} veh`, higherBest: false },
      { label: 'Composite Safety Index (0–100)', vals: results.map(r => r.m.safetyScore), fmt: v => `${v} / 100`, higherBest: true },
      { label: 'Ped–Veh Conflict Rate (/100 trips)', vals: results.map(r => r.m.conflictRate), fmt: v => `${v}`, higherBest: false },
      { label: 'Avg Unprotected Aisle Crossings', vals: results.map(r => r.g.avgCrossings), fmt: v => `${v}`, higherBest: false },
      { label: 'Emergency / Fire Lane Access', vals: results.map(r => r.g.firePass), fmt: v => v, textOnly: true },
      { label: 'Avg Walk Distance to Subaru Park', vals: results.map(r => r.g.avgWalkFt), fmt: v => `${v} ft`, higherBest: false },
      { label: 'Green / Stormwater BMP Area', vals: results.map(r => r.g.greenSqFt), fmt: v => `${v.toLocaleString()} sq ft`, higherBest: true },
      { label: 'Est. Site Paving & Safety Cost', vals: results.map(r => r.g.costM), fmt: (v, r) => r.id === 'BASE' ? '$0.00M' : `$${v.toFixed(2)}M`, higherBest: false, skipBaseBest: true },
      { label: 'Weighted Stakeholder Score (0–100)', vals: results.map(r => r.m.overallScore), fmt: v => `${v} / 100`, higherBest: true, isTotal: true },
    ];

    const tbody = document.getElementById('compareTbody');
    tbody.innerHTML = '';

    for (const row of rows) {
      const tr = document.createElement('tr');
      if (row.isTotal) tr.className = 'row-total';
      const tdLabel = document.createElement('td');
      tdLabel.textContent = row.label;
      tr.appendChild(tdLabel);

      let bestVal = null;
      let worstVal = null;
      if (!row.textOnly) {
        const subset = row.skipBaseBest ? row.vals.slice(0, 3) : row.vals;
        bestVal = row.higherBest ? Math.max(...subset) : Math.min(...subset);
        worstVal = row.higherBest ? Math.min(...row.vals) : Math.max(...row.vals);
      }

      results.forEach((r, idx) => {
        const td = document.createElement('td');
        const val = row.vals[idx];
        td.textContent = row.fmt(val, r);
        if (!row.textOnly) {
          if (val === bestVal && !(row.skipBaseBest && r.id === 'BASE')) {
            td.classList.add('cell-best');
          } else if (val === worstVal && val !== bestVal) {
            td.classList.add('cell-worst');
          }
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }

    // Winner takeaway summary
    const proposed = results.slice(0, 3);
    const winner = proposed.reduce((a, b) => (b.m.overallScore > a.m.overallScore ? b : a), proposed[0]);
    const base = results[3];
    document.getElementById('compareSummary').innerHTML = `
      <strong>Benchmark Summary (${state.occupancyPct}% Occupancy · ${state.gates} Exits · ${state.yardsSplitPct}% Lingering at The Yards · ${state.weather.toUpperCase()}):</strong><br/>
      Under your current stakeholder priority weights (Safety=${state.weights.safety}, Capacity=${state.weights.capacity}, Flow=${state.weights.flow}, Green/Cost=${state.weights.green}),
      <strong>${LAYOUT_META[winner.id].name}</strong> ranks highest at <strong>${winner.m.overallScore}/100</strong>
      (${winner.g.totalOpen} stalls, ${winner.m.exit90Min} min 90% exit, Safety ${winner.m.safetyScore}/100).
      Compared to the <strong>Existing Gravel Baseline</strong> (Safety ${base.m.safetyScore}/100, ${base.m.exit90Min} min exit),
      it cuts vehicle–pedestrian conflict rates by <strong>${Math.round((1 - winner.m.conflictRate / base.m.conflictRate) * 100)}%</strong>.
    `;

    document.getElementById('compareModal').classList.remove('hidden');
  }

  function exportBenchmarkCsv() {
    if (!lastBenchmark) return;
    const headers = ['Criterion', 'Layout A (90 deg Grid)', 'Layout B (60 deg + Spine)', 'Layout C (Aligned + Green)', 'Existing Gravel Baseline'];
    const lines = [headers.join(',')];
    const tableRows = document.querySelectorAll('#compareTbody tr');
    tableRows.forEach(tr => {
      const cells = Array.from(tr.querySelectorAll('td')).map(td => `"${td.textContent.replace(/"/g, '""')}"`);
      lines.push(cells.join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yards-parking-benchmark-${state.occupancyPct}pct-${state.gates}gates.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ---- Event Wiring ----
  function bindEvents() {
    // Layout tabs
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        state.layoutId = btn.dataset.layout;
        resetSimulation();
      });
    });

    // Mode switch
    document.querySelectorAll('#modeSwitch .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#modeSwitch .seg-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.mode = btn.dataset.mode;
        resetSimulation();
      });
    });

    // Play/Pause & Reset
    const btnPlay = document.getElementById('btnPlayPause');
    btnPlay.addEventListener('click', () => {
      state.running = !state.running;
      btnPlay.textContent = state.running ? 'Pause' : 'Play';
    });
    document.getElementById('btnReset').addEventListener('click', resetSimulation);

    // Speed buttons
    document.querySelectorAll('#speedGroup .spd-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#speedGroup .spd-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.speedMult = Number(btn.dataset.speed);
      });
    });

    // Design tweaks
    document.getElementById('selGates').addEventListener('change', e => {
      state.gates = Number(e.target.value);
      resetSimulation();
    });
    document.getElementById('selPhase').addEventListener('change', e => {
      state.phase = e.target.value;
      resetSimulation();
    });
    document.getElementById('rngBioswale').addEventListener('input', e => {
      state.bioswaleFt = Number(e.target.value);
      document.getElementById('valBioswale').textContent = `${state.bioswaleFt} ft`;
      resetSimulation();
    });
    document.getElementById('chkSpeedHumps').addEventListener('change', e => {
      state.speedHumps = e.target.checked;
      resetSimulation();
    });
    document.getElementById('chkTCO').addEventListener('change', e => {
      state.tco = e.target.checked;
      resetSimulation();
    });
    document.getElementById('chkLeased').addEventListener('change', e => {
      state.showLeased = e.target.checked;
    });
    document.getElementById('chkHeatmap').addEventListener('change', e => {
      state.showHeatmap = e.target.checked;
    });

    // Scenario controls
    document.getElementById('rngOccupancy').addEventListener('input', e => {
      state.occupancyPct = Number(e.target.value);
      document.getElementById('valOccupancy').textContent = `${state.occupancyPct}%`;
      resetSimulation();
    });
    document.getElementById('rngYardsSplit').addEventListener('input', e => {
      state.yardsSplitPct = Number(e.target.value);
      document.getElementById('valYardsSplit').textContent = `${state.yardsSplitPct}%`;
      resetSimulation();
    });
    document.getElementById('selWeather').addEventListener('change', e => {
      state.weather = e.target.value;
      resetSimulation();
    });

    // Stakeholder weight sliders
    const weightMap = [
      ['wSafety', 'vwSafety', 'safety'],
      ['wCapacity', 'vwCapacity', 'capacity'],
      ['wFlow', 'vwFlow', 'flow'],
      ['wGreen', 'vwGreen', 'green'],
    ];
    weightMap.forEach(([id, valId, key]) => {
      document.getElementById(id).addEventListener('input', e => {
        state.weights[key] = Number(e.target.value);
        document.getElementById(valId).textContent = e.target.value;
        if (geom) updateStaticUI(geom, computeThroughputMetrics(geom, state));
      });
    });

    // Compare Modal
    document.getElementById('btnOpenCompare').addEventListener('click', runAllLayoutBenchmark);
    document.getElementById('btnCloseCompare').addEventListener('click', () => {
      document.getElementById('compareModal').classList.add('hidden');
    });
    document.getElementById('btnExportCsv').addEventListener('click', exportBenchmarkCsv);
    document.getElementById('compareModal').addEventListener('click', e => {
      if (e.target.id === 'compareModal') {
        document.getElementById('compareModal').classList.add('hidden');
      }
    });
  }

  // ---- Main Animation Loop ----
  function loop(nowMs) {
    const rawDt = Math.min(0.05, (nowMs - lastFrameMs) / 1000);
    lastFrameMs = nowMs;

    if (state.running) {
      // 1 real second at 1x speed = 8 simulated seconds (so a 25-min exit plays out briskly)
      stepSimulation(rawDt * 8 * state.speedMult);
    }
    render();
    requestAnimationFrame(loop);
  }

  // Boot
  bindEvents();
  resetSimulation();
  requestAnimationFrame(loop);
})();
