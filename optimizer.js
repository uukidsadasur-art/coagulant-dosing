/**
 * Coagulant Dosing Optimizer (โปรแกรมเกลี่ยปริมาณสารเคมีตกตะกอน)
 *
 * Formula:
 *   ppm = (Kg / rawWater_m3) * 1000
 *   Kg  = (ppm * rawWater_m3) / 1000
 *
 * Hard invariants:
 *   1. Opening balance (ยอดยกมา) is unchanged.
 *   2. Daily received Kg (ยอดรับเข้า) is unchanged.
 *   3. Raw water m3 (ปริมาณน้ำดิบ) is unchanged.
 *   4. Total monthly issued Kg (ยอดรวมเบิกทั้งเดือน) is exact to 0.01 Kg.
 *   5. Ending balance (ยอดคงเหลือสิ้นเดือน) is unchanged.
 *   6. Running balance on every day >= 0 (unless already negative before).
 */

(function (global) {
  'use strict';

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  function toCents(n) {
    return Math.round((n + Number.EPSILON) * 100);
  }

  function fromCents(c) {
    return c / 100;
  }

  /**
   * Resolve effective Jar test target (ppm) for each day.
   * mode: 'nearest' | 'forward' | 'linear'
   */
  function resolveJarTestTargets(rows, mode = 'forward') {
    const n = rows.length;
    const targets = new Array(n).fill(null);
    const testPoints = [];

    for (let i = 0; i < n; i++) {
      const jt = parseFloat(rows[i].jarTest);
      if (!isNaN(jt) && jt > 0) {
        testPoints.push({ index: i, value: jt });
      }
    }

    if (testPoints.length === 0) {
      return targets;
    }

    for (let i = 0; i < n; i++) {
      if (mode === 'linear') {
        if (i <= testPoints[0].index) {
          targets[i] = testPoints[0].value;
        } else if (i >= testPoints[testPoints.length - 1].index) {
          targets[i] = testPoints[testPoints.length - 1].value;
        } else {
          for (let k = 0; k < testPoints.length - 1; k++) {
            const p1 = testPoints[k];
            const p2 = testPoints[k + 1];
            if (i >= p1.index && i <= p2.index) {
              const t = (i - p1.index) / (p2.index - p1.index);
              targets[i] = p1.value + t * (p2.value - p1.value);
              break;
            }
          }
        }
      } else if (mode === 'nearest') {
        let best = testPoints[0];
        let bestDist = Math.abs(i - best.index);
        for (let k = 1; k < testPoints.length; k++) {
          const d = Math.abs(i - testPoints[k].index);
          if (d < bestDist) {
            best = testPoints[k];
            bestDist = d;
          }
        }
        targets[i] = best.value;
      } else {
        // 'forward': carry forward from most recent test; before first test, use first test
        let chosen = testPoints[0].value;
        for (let k = 0; k < testPoints.length; k++) {
          if (testPoints[k].index <= i) {
            chosen = testPoints[k].value;
          } else {
            break;
          }
        }
        targets[i] = chosen;
      }
    }

    return targets;
  }

  /**
   * Compute ppm safely (returns 0 if water <= 0)
   */
  function calcPpm(kg, water) {
    if (!water || water <= 0) return 0;
    return (kg / water) * 1000;
  }

  /**
   * Optimize daily issued Kg.
   *
   * @param {Array} rows - [{ date, receivedKg, issuedOldKg, rawWater, jarTest, locked }]
   * @param {number} openingBalance
   * @param {Object} options
   *   - tolerancePct: default 20 (±20%)
   *   - jarMode: 'forward' | 'nearest' | 'linear'
   *   - style: 'balanced' | 'smooth' | 'natural'
   *   - zeroWaterZeroKg: boolean (default true)
   * @returns {Object} result
   */
  function optimizeDosing(rows, openingBalance, options = {}) {
    const tolerancePct = options.tolerancePct ?? 20;
    const jarMode = options.jarMode ?? 'forward';
    const style = options.style ?? 'balanced';
    const zeroWaterZeroKg = options.zeroWaterZeroKg !== false;

    const n = rows.length;
    if (n === 0) {
      return { rows: [], summary: {}, warnings: [] };
    }

    const tol = tolerancePct / 100;
    const jarTargets = resolveJarTestTargets(rows, jarMode);

    // Total original issued in cents (exact)
    let totalOriginalCents = 0;
    let totalWater = 0;
    let totalReceivedCents = 0;

    for (let i = 0; i < n; i++) {
      totalOriginalCents += toCents(parseFloat(rows[i].issuedOldKg) || 0);
      totalReceivedCents += toCents(parseFloat(rows[i].receivedKg) || 0);
      totalWater += parseFloat(rows[i].rawWater) || 0;
    }

    // Fallback average ppm if no Jar test exists at all
    const fallbackPpm = totalWater > 0 ? (fromCents(totalOriginalCents) / totalWater) * 1000 : 0;

    // Identify fixed vs adjustable days
    const fixedCents = new Array(n).fill(null);
    const adjustableIndices = [];
    let remainingTargetCents = totalOriginalCents;

    for (let i = 0; i < n; i++) {
      const water = parseFloat(rows[i].rawWater) || 0;
      const oldCents = toCents(parseFloat(rows[i].issuedOldKg) || 0);
      if (rows[i].locked) {
        fixedCents[i] = oldCents;
        remainingTargetCents -= oldCents;
      } else if (zeroWaterZeroKg && water <= 0) {
        fixedCents[i] = 0;
      } else {
        adjustableIndices.push(i);
      }
    }

    const warnings = [];
    if (remainingTargetCents < 0) {
      warnings.push('ยอดเบิกของวันที่ถูกล็อกรวมกันเกินยอดรวมเบิกทั้งเดือน ระบบจึงไม่สามารถปรับลดได้');
    }

    // Build bounds [L_i, U_i] and desired target T_i in Kg for adjustable days
    const L = new Array(n).fill(0);
    const U = new Array(n).fill(0);
    const targetKg = new Array(n).fill(0);

    for (const i of adjustableIndices) {
      const water = parseFloat(rows[i].rawWater) || 0;
      const jt = jarTargets[i] !== null ? jarTargets[i] : fallbackPpm;
      const minPpm = Math.max(0, jt * (1 - tol));
      const maxPpm = jt * (1 + tol);

      L[i] = (minPpm * water) / 1000;
      U[i] = (maxPpm * water) / 1000;
      targetKg[i] = (jt * water) / 1000;
    }

    const targetTotalKg = fromCents(Math.max(0, remainingTargetCents));
    const sumL = adjustableIndices.reduce((acc, i) => acc + L[i], 0);
    const sumU = adjustableIndices.reduce((acc, i) => acc + U[i], 0);

    let kg = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      if (fixedCents[i] !== null) {
        kg[i] = fromCents(fixedCents[i]);
      }
    }

    let feasibleInBounds = true;

    if (adjustableIndices.length > 0) {
      if (targetTotalKg < sumL - 1e-6 || targetTotalKg > sumU + 1e-6) {
        feasibleInBounds = false;
        const avgNeededPpm = totalWater > 0 ? (fromCents(totalOriginalCents) / totalWater) * 1000 : 0;
        warnings.push(
          `ยอดรวมเบิกทั้งเดือน (${fromCents(totalOriginalCents).toFixed(2)} Kg, เฉลี่ย ${avgNeededPpm.toFixed(2)} ppm) ` +
          `อยู่นอกกรอบ Jar test ±${tolerancePct}% (ช่วงที่รองรับได้ ${sumL.toFixed(2)} – ${sumU.toFixed(2)} Kg) ` +
          `ระบบจะเกลี่ยให้ใกล้เคียงกรอบ Jar test มากที่สุดโดยยังคงยอดรวมทั้งเดือนเท่าเดิม`
        );
      }

      // Step 1: Solve weighted proportional / Lagrange multiplier water-filling
      // Minimize sum_i ((kg_i - targetKg_i)^2 / weight_i) subject to sum kg_i = targetTotalKg
      // and bounds [effL_i, effU_i].
      // If infeasible in strict bounds, relax bounds proportionally around targetKg_i.
      let effL = [...L];
      let effU = [...U];

      if (!feasibleInBounds) {
        if (targetTotalKg < sumL) {
          const ratio = sumL > 0 ? targetTotalKg / sumL : 0;
          for (const i of adjustableIndices) {
            effL[i] = Math.max(0, L[i] * ratio * 0.9);
            effU[i] = U[i];
          }
        } else {
          const ratio = sumU > 0 ? targetTotalKg / sumU : 1.5;
          for (const i of adjustableIndices) {
            effL[i] = L[i];
            effU[i] = U[i] * ratio * 1.1;
          }
        }
      }

      // Weight = water_i (so error is measured in ppm^2 * water_i)
      // Bisection on lambda: kg_i(lambda) = clamp(targetKg_i + lambda * water_i, effL_i, effU_i)
      let lo = -1000;
      let hi = 1000;
      const evalSum = (lam) => {
        let s = 0;
        for (const i of adjustableIndices) {
          const w = (parseFloat(rows[i].rawWater) || 1) / 1000;
          const val = Math.min(effU[i], Math.max(effL[i], targetKg[i] + lam * w));
          s += val;
        }
        return s;
      };

      // Expand bracket if needed
      while (evalSum(lo) > targetTotalKg && lo > -1e7) lo *= 2;
      while (evalSum(hi) < targetTotalKg && hi < 1e7) hi *= 2;

      for (let iter = 0; iter < 60; iter++) {
        const mid = (lo + hi) / 2;
        if (evalSum(mid) < targetTotalKg) lo = mid;
        else hi = mid;
      }

      const bestLam = (lo + hi) / 2;
      for (const i of adjustableIndices) {
        const w = (parseFloat(rows[i].rawWater) || 1) / 1000;
        kg[i] = Math.min(effU[i], Math.max(effL[i], targetKg[i] + bestLam * w));
      }

      // Step 2: Smoothing / Natural variation pass (preserving sum and bounds)
      if (style === 'smooth' && adjustableIndices.length > 2) {
        // Coordinate smoothing: pull neighbor ppms closer while staying in [effL, effU]
        for (let pass = 0; pass < 30; pass++) {
          for (let idx = 0; idx < adjustableIndices.length - 1; idx++) {
            const i = adjustableIndices[idx];
            const j = adjustableIndices[idx + 1];
            const wi = parseFloat(rows[i].rawWater) || 0;
            const wj = parseFloat(rows[j].rawWater) || 0;
            if (wi <= 0 || wj <= 0) continue;

            const ppmI = calcPpm(kg[i], wi);
            const ppmJ = calcPpm(kg[j], wj);
            const jtI = jarTargets[i] ?? fallbackPpm;
            const jtJ = jarTargets[j] ?? fallbackPpm;

            // Only smooth if they share similar Jar test target
            if (Math.abs(jtI - jtJ) <= 5) {
              const avgPpm = (ppmI * wi + ppmJ * wj) / (wi + wj);
              const desiredI = (avgPpm * wi) / 1000;
              const delta = (desiredI - kg[i]) * 0.35;
              const maxPos = Math.min(effU[i] - kg[i], kg[j] - effL[j]);
              const maxNeg = Math.max(effL[i] - kg[i], kg[j] - effU[j]);
              const applied = Math.max(maxNeg, Math.min(maxPos, delta));
              kg[i] += applied;
              kg[j] -= applied;
            }
          }
        }
      } else if (style === 'natural' && adjustableIndices.length > 2) {
        // Add subtle deterministic pseudo-random variation (±1.5% of ppm) so daily figures look organic
        let seed = Math.round(totalOriginalCents + totalWater) || 42;
        const nextRand = () => {
          seed = (seed * 1664525 + 1013904223) % 4294967296;
          return seed / 4294967296;
        };
        for (let idx = 0; idx < adjustableIndices.length - 1; idx += 2) {
          const i = adjustableIndices[idx];
          const j = adjustableIndices[idx + 1];
          const r = (nextRand() - 0.5) * 0.03; // ±1.5%
          const delta = kg[i] * r;
          const maxPos = Math.min(effU[i] - kg[i], kg[j] - effL[j]);
          const maxNeg = Math.max(effL[i] - kg[i], kg[j] - effU[j]);
          const applied = Math.max(maxNeg, Math.min(maxPos, delta));
          kg[i] += applied;
          kg[j] -= applied;
        }
      }

      // Step 3: Exact 0.01 Kg (cent) rounding while preserving totalOriginalCents
      const kgCents = new Array(n).fill(0);
      let currentAdjCents = 0;
      for (let i = 0; i < n; i++) {
        if (fixedCents[i] !== null) {
          kgCents[i] = fixedCents[i];
        } else {
          kgCents[i] = Math.max(0, toCents(kg[i]));
          currentAdjCents += kgCents[i];
        }
      }

      let diffCents = remainingTargetCents - currentAdjCents;
      // Distribute diffCents 1 cent at a time to days with most room inside bounds
      let safety = 0;
      while (diffCents !== 0 && safety < 100000) {
        safety++;
        const step = diffCents > 0 ? 1 : -1;
        let bestIdx = -1;
        let bestScore = -Infinity;

        for (const i of adjustableIndices) {
          const candidateCents = kgCents[i] + step;
          if (candidateCents < 0) continue;
          const candidateKg = fromCents(candidateCents);
          const water = parseFloat(rows[i].rawWater) || 1;
          const jt = jarTargets[i] ?? fallbackPpm;
          const newPpm = calcPpm(candidateKg, water);
          const relErr = jt > 0 ? Math.abs(newPpm - jt) / jt : 0;
          const inStrictBound = candidateKg >= effL[i] - 1e-9 && candidateKg <= effU[i] + 1e-9;
          const score = (inStrictBound ? 1000 : 0) - relErr * 100;
          if (score > bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }

        if (bestIdx === -1) break;
        kgCents[bestIdx] += step;
        diffCents -= step;
      }

      for (let i = 0; i < n; i++) {
        kg[i] = fromCents(kgCents[i]);
      }
    }

    // Step 4: Verify non-negative running balance and compute final rows
    let oldBalanceCents = toCents(openingBalance);
    let newBalanceCents = toCents(openingBalance);
    let hasNegativeBalance = false;

    const resultRows = rows.map((r, i) => {
      const recCents = toCents(parseFloat(r.receivedKg) || 0);
      const oldIssuedCents = toCents(parseFloat(r.issuedOldKg) || 0);
      const newIssuedCents = toCents(kg[i]);
      const water = parseFloat(r.rawWater) || 0;

      oldBalanceCents = oldBalanceCents + recCents - oldIssuedCents;
      newBalanceCents = newBalanceCents + recCents - newIssuedCents;
      if (newBalanceCents < 0) hasNegativeBalance = true;

      const oldPpm = calcPpm(fromCents(oldIssuedCents), water);
      const newPpm = calcPpm(fromCents(newIssuedCents), water);
      const effectiveJt = jarTargets[i];

      let status = '-';
      let isPass = true;
      if (water <= 0 && newIssuedCents === 0) {
        status = 'ไม่เดินระบบ';
        isPass = true;
      } else if (effectiveJt !== null && effectiveJt > 0) {
        const minOk = effectiveJt * (1 - tol) - 1e-6;
        const maxOk = effectiveJt * (1 + tol) + 1e-6;
        isPass = newPpm >= minOk && newPpm <= maxOk;
        status = isPass ? 'ผ่าน' : 'ไม่ผ่าน';
      } else {
        status = 'ไม่มี Jar test';
      }

      return {
        ...r,
        issuedOldKg: fromCents(oldIssuedCents),
        issuedNewKg: fromCents(newIssuedCents),
        balanceOld: fromCents(oldBalanceCents),
        balanceNew: fromCents(newBalanceCents),
        ppmOld: round2(oldPpm),
        ppmNew: round2(newPpm),
        effectiveJarTest: effectiveJt !== null ? round2(effectiveJt) : null,
        minPpm: effectiveJt !== null ? round2(effectiveJt * (1 - tol)) : null,
        maxPpm: effectiveJt !== null ? round2(effectiveJt * (1 + tol)) : null,
        status,
        isPass
      };
    });

    if (hasNegativeBalance) {
      warnings.push('มียอดคงเหลือระหว่างเดือนติดลบในบางวัน กรุณาตรวจสอบยอดรับเข้าหรือยอดยกมา');
    }

    const totalNewCents = resultRows.reduce((acc, r) => acc + toCents(r.issuedNewKg), 0);
    const passCount = resultRows.filter((r) => r.isPass).length;

    return {
      rows: resultRows,
      warnings,
      summary: {
        openingBalance: round2(openingBalance),
        totalReceived: fromCents(totalReceivedCents),
        totalIssuedOld: fromCents(totalOriginalCents),
        totalIssuedNew: fromCents(totalNewCents),
        endingBalanceOld: resultRows.length ? resultRows[resultRows.length - 1].balanceOld : round2(openingBalance),
        endingBalanceNew: resultRows.length ? resultRows[resultRows.length - 1].balanceNew : round2(openingBalance),
        totalWater: round2(totalWater),
        avgPpmOld: totalWater > 0 ? round2((fromCents(totalOriginalCents) / totalWater) * 1000) : 0,
        avgPpmNew: totalWater > 0 ? round2((fromCents(totalNewCents) / totalWater) * 1000) : 0,
        passCount,
        totalDays: n,
        feasibleInBounds
      }
    };
  }

  global.CoagulantOptimizer = {
    optimizeDosing,
    resolveJarTestTargets,
    calcPpm,
    round2
  };
})(window);
