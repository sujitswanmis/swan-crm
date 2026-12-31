/**
 * Shared GPS Route Noise Filter, Stationary Drift Collapser, Offline-Gap Segmenter,
 * and OSRM /match Road Snapper (used consistently on both server & client).
 */

export function haversineMeters(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return 0;
  const nLat1 = Number(lat1);
  const nLon1 = Number(lon1);
  const nLat2 = Number(lat2);
  const nLon2 = Number(lon2);
  if (isNaN(nLat1) || isNaN(nLon1) || isNaN(nLat2) || isNaN(nLon2)) return 0;
  if ((Math.abs(nLat1) < 0.01 && Math.abs(nLon1) < 0.01) || (Math.abs(nLat2) < 0.01 && Math.abs(nLon2) < 0.01)) {
    return 0;
  }
  const R = 6371000;
  const dLat = ((nLat2 - nLat1) * Math.PI) / 180;
  const dLon = ((nLon2 - nLon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((nLat1 * Math.PI) / 180) *
      Math.cos((nLat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getAccuracyValue(p) {
  const raw = p?.accuracy_meters != null ? Number(p.accuracy_meters) : NaN;
  return isNaN(raw) ? null : raw;
}

function pickBestClusterCoordinate(cluster) {
  let best = cluster[cluster.length - 1];
  let bestAcc = getAccuracyValue(best);
  if (bestAcc == null) bestAcc = Infinity;

  for (let i = 0; i < cluster.length; i++) {
    const acc = getAccuracyValue(cluster[i]);
    if (acc != null && acc <= bestAcc) {
      bestAcc = acc;
      best = cluster[i];
    }
  }
  return best;
}

function emitCollapsedCluster(cluster, output, timed = false) {
  if (!cluster || cluster.length === 0) return;
  const best = pickBestClusterCoordinate(cluster);
  const first = cluster[0];
  const last = cluster[cluster.length - 1];
  const prevEmitted = output.length > 0 ? output[output.length - 1] : null;

  let isTrueGap = false;
  let entryIsOffline = Boolean(first.isOffline);
  if (prevEmitted) {
    const distFromPrev = haversineMeters(prevEmitted.lat, prevEmitted.lng, best.lat, best.lng);
    const dtPrevSec =
      first.time && prevEmitted.time
        ? Math.max(0, (new Date(first.time).getTime() - new Date(prevEmitted.time).getTime()) / 1000)
        : 0;
    isTrueGap = Boolean(distFromPrev > 1000 || (distFromPrev >= 30 && dtPrevSec > 300));
    entryIsOffline = Boolean(first.isOffline || isTrueGap);
  }

  const entryPoint = {
    ...first,
    lat: best.lat,
    lng: best.lng,
    accuracy_meters: getAccuracyValue(best) ?? getAccuracyValue(first),
    speed: Math.max(0, Math.round(Number(first.speed || 0))),
    isOffline: entryIsOffline,
    isBlindGap: isTrueGap
  };
  output.push(entryPoint);

  const clusterSpanSec =
    first.time && last.time
      ? Math.max(0, (new Date(last.time).getTime() - new Date(first.time).getTime()) / 1000)
      : 0;

  if (cluster.length > 1 && (timed ? clusterSpanSec > 0 : clusterSpanSec >= 30)) {
    output.push({
      ...last,
      lat: best.lat,
      lng: best.lng,
      accuracy_meters: getAccuracyValue(best) ?? getAccuracyValue(last),
      speed: 0,
      isOffline: Boolean(last.isOffline),
      ...(timed ? { stationaryEnd: true } : {}),
      isBlindGap: false
    });
  }
}

// Drop an isolated uncorroborated leading anchor (e.g. a coarse punch-in fix)
// when the very next fix jumps impossibly far to a cluster confirmed by subsequent pings.
function removeLeadingOutlierAnchors(points) {
  let startIdx = 0;
  const distance = (a, b) => haversineMeters(a.lat, a.lng, b.lat, b.lng);
  while (points.length - startIdx >= 4 && startIdx < 3) {
    const first = points[startIdx];
    const second = points[startIdx + 1];
    // Never discard a crisp GPS/network start fix in favor of coarse lookahead drift.
    if (first.accuracy_meters != null && first.accuracy_meters <= 30) break;
    const firstMs = Date.parse(first.time);
    const secondMs = Date.parse(second.time);
    if (!Number.isFinite(firstMs) || !Number.isFinite(secondMs)) break;
    const dt = (secondMs - firstMs) / 1000;
    const dist = distance(first, second);
    const impossibleFirstHop = dist >= 150 && dt <= 30 && (dt <= 0 || dist * 3.6 > 130 * dt);
    const unverifiedFarStart = first.accuracy_meters == null && dist >= 250 && dt <= 60;
    if (!impossibleFirstHop && !unverifiedFarStart) break;

    const lookahead = points.slice(startIdx + 1, Math.min(points.length, startIdx + 9)).filter(p => {
      const ms = Date.parse(p.time);
      return Number.isFinite(ms) && ms - secondMs <= 180000;
    });
    if (lookahead.length < 3) break;
    const returnsNearFirst = lookahead.some(p => distance(first, p) <= 150);
    if (returnsNearFirst) break;
    let hasCorroboratedPair = false;
    for (let a = 0; a < lookahead.length && !hasCorroboratedPair; a++) {
      for (let b = a + 1; b < lookahead.length; b++) {
        if (distance(lookahead[a], lookahead[b]) <= 120) {
          hasCorroboratedPair = true;
          break;
        }
      }
    }
    if (!hasCorroboratedPair) break;
    startIdx++;
  }
  return startIdx > 0 ? points.slice(startIdx) : points;
}

// Inspect the original time sequence before removing individual spikes. A second
// displaced fix can look plausible once the first impossible hop is removed.
function removePlaybackBounces(points, shiftEnd) {
  points = removeLeadingOutlierAnchors(points);
  const kept = [];
  const distance = (a, b) => haversineMeters(a.lat, a.lng, b.lat, b.lng);
  const isImpossibleHop = (a, b) => {
    const d = distance(a, b);
    if (d < 25) return false;
    const dt = (Date.parse(b.time) - Date.parse(a.time)) / 1000;
    return dt <= 0 || d * 3.6 > 130 * dt;
  };
  const distinctCount = (fixes) => {
    let last = fixes[0];
    let count = 1;
    for (let k = 1; k < fixes.length; k++) {
      if (distance(last, fixes[k]) > 25) {
        last = fixes[k];
        count++;
      }
    }
    return count;
  };
  for (let i = 0; i < points.length; i++) {
    const start = points[i];
    kept.push(start);
    const away = points[i + 1];
    if (!away) continue;
    const departure = distance(start, away);
    const startMs = Date.parse(start.time);
    const departureSeconds = (Date.parse(away.time) - startMs) / 1000;
    const impossibleDeparture = departureSeconds <= 0 ? departure >= 25 : departure * 3.6 > 130 * departureSeconds;
    const afterDwell = kept.length >= 3 && kept.slice(-3, -1).every(p =>
      p.speed <= 3 && startMs - Date.parse(p.time) <= 120000 && distance(start, p) <= 40);
    // Count recent kept fixes near the same base regardless of synthetic fused speed.
    let recentBaseFixes = 0;
    for (let k = kept.length - 2; k >= 0; k--) {
      if (startMs - Date.parse(kept[k].time) > 180000) break;
      if (distance(start, kept[k]) <= 40) {
        recentBaseFixes++;
        if (recentBaseFixes >= 2) break;
      }
    }
    const hasRecentCluster = afterDwell || recentBaseFixes >= 2;
    // Allow 25-39m excursions on impossible hops (e.g. 38m in 0.9s) or established stationary clusters.
    if (departure < (impossibleDeparture || hasRecentCluster ? 25 : 40) || departure > 1500) continue;
    // Do not treat an active moving driver on a crisp plausible step as a stationary base.
    if (start.speed > 5 && away.speed > 5 && !impossibleDeparture && !hasRecentCluster) continue;

    // Two alternating excursions with no intervening progress can each be
    // too slow for the single-spike threshold. Keep the fixes at the base.
    if (departure >= 45 && i + 4 < points.length) {
      let end = i;
      while (end + 2 < points.length) {
        const out = points[end + 1], back = points[end + 2];
        const span = (Date.parse(back.time) - Date.parse(points[end].time)) / 1000;
        const outHopBad = isImpossibleHop(points[end], out) || isImpossibleHop(out, back);
        const outProviderFlip = Boolean(points[end].location_provider && out.location_provider &&
          points[end].location_provider !== out.location_provider);
        const outPlausibleBounce = outHopBad || outProviderFlip || (out.speed <= 5 && back.speed <= 3) ||
          (out.accuracy_meters != null && out.accuracy_meters >= 35);
        if (span > 90 || departure * 2 * 3.6 < 9 * span || !outPlausibleBounce ||
            distance(away, out) > 35 || distance(start, back) > 35) break;
        end += 2;
      }
      if (end >= i + 4) {
        for (let k = i + 2; k < end; k += 2) kept.push(points[k]);
        i = end - 1;
        continue;
      }
    }

    let lastDistinct = away;
    let distinctFixes = 1;
    let maxRadius = departure;
    let allZeroSoFar = (away.speed || 0) <= 3;
    const maxScanCount = impossibleDeparture && allZeroSoFar ? 24 : 20;
    for (let j = i + 1; j < points.length && j <= i + maxScanCount; j++) {
      const fix = points[j];
      const elapsed = (Date.parse(fix.time) - startMs) / 1000;
      if (elapsed > 300) break;
      const radius = distance(start, fix);
      if (radius > 1500) break;
      maxRadius = Math.max(maxRadius, radius);
      const prevForMidCheck = points[j - 1];
      const gapFromPrevSec = (Date.parse(fix.time) - Date.parse(prevForMidCheck.time)) / 1000;
      // Ignore a sub-2s synthetic fused midpoint pulling partway back toward base.
      const isPullbackMidpoint = radius > 20 && radius <= 40 && gapFromPrevSec <= 2 &&
        (fix.speed || 0) > 5 && distance(prevForMidCheck, fix) >= 15;
      const returnRadius = departure < 40 ? 20 : 40;
      if (radius <= returnRadius && !isPullbackMidpoint) {
        const previous = points[j - 1];
        const step = distance(previous, fix);
        const seconds = (Date.parse(fix.time) - Date.parse(previous.time)) / 1000;
        const impossibleReturn = step >= 25 && (seconds <= 0 || step * 3.6 > 130 * seconds);
        const excursion = points.slice(i + 1, j);
        const excursionSpan = (Date.parse(previous.time) - Date.parse(away.time)) / 1000;
        const allZeroOrLowSpeed = excursion.every(p => (p.speed || 0) <= 3);
        const lowSpeedMajority = excursion.filter(p => (p.speed || 0) <= 3).length >= Math.max(1, excursion.length - 1);
        const allCoarse = excursion.every(p => p.accuracy_meters != null && p.accuracy_meters >= 35);
        const maxExcAcc = excursion.reduce((m, p) => Math.max(m, p.accuracy_meters || 0), 0);
        const hasMidPoint = excursion.length === 2 && distance(away, previous) <= departure * 0.65;
        let hasProviderChange = false;
        let hasInternalImpossible = false;
        for (let k = 0; k < excursion.length; k++) {
          const cur = excursion[k];
          const prevFix = k === 0 ? start : excursion[k - 1];
          if (isImpossibleHop(prevFix, cur)) hasInternalImpossible = true;
          if (cur.location_provider && ((start.location_provider && cur.location_provider !== start.location_provider) ||
              (fix.location_provider && cur.location_provider !== fix.location_provider))) {
            hasProviderChange = true;
          }
        }
        // Zero can mean speed unavailable. Require supporting evidence for
        // a fast reversal: impossible hop, provider change, coarse accuracy, or a stationary cluster.
        const providerChangedStrict = start.location_provider && away.location_provider && fix.location_provider &&
          away.location_provider !== start.location_provider && away.location_provider !== fix.location_provider;
        const avgExcursionKmh = elapsed > 0 ? ((departure + step) * 3.6) / elapsed : 999;
        const legacyIsolatedBounce = elapsed <= 60 && allZeroOrLowSpeed && fix.speed <= 3 && excursionSpan <= 10 &&
          ((distinctFixes === 1 && (afterDwell || providerChangedStrict) &&
            (departure + step) * 3.6 >= (afterDwell ? 9 : 18) * elapsed) ||
           (afterDwell && distinctFixes === 2 && distance(away, previous) <= departure * 0.3 &&
            (departure + step) * 3.6 >= 36 * elapsed));
        const multiSpikeZeroSpdStarburst = elapsed <= 150 && allZeroOrLowSpeed && (impossibleDeparture || impossibleReturn || hasInternalImpossible) &&
          (hasRecentCluster || impossibleDeparture && impossibleReturn);
        const impossibleExcursionBounce = elapsed <= 150 && (impossibleDeparture || impossibleReturn || hasInternalImpossible) &&
          (distinctFixes <= 3 || hasRecentCluster || elapsed <= 90 || multiSpikeZeroSpdStarburst);
        const providerFlipBounce = hasProviderChange && distinctFixes <= 2 && elapsed <= 120 &&
          (allZeroOrLowSpeed || excursionSpan <= 25 || hasMidPoint || hasRecentCluster) &&
          avgExcursionKmh >= (hasRecentCluster ? 8 : 14);
        const stationaryStarburstBounce = hasRecentCluster && distinctFixes <= 3 && elapsed <= 150 &&
          (allZeroOrLowSpeed || allCoarse || avgExcursionKmh >= 18 || excursionSpan <= 20 || hasMidPoint) &&
          maxRadius <= (allCoarse ? 250 : 1200);
        // Longer indoor GPS drift (<=300s, <=110m radius) stuck off-anchor with low speed that snaps back to base.
        const extendedIndoorDrift = hasRecentCluster && maxRadius <= 110 && elapsed <= 300 &&
          lowSpeedMajority && (allZeroOrLowSpeed || excursion.every(p => (p.speed || 0) <= 3 || p.location_provider === 'fused')) &&
          (hasProviderChange || allCoarse || impossibleDeparture || impossibleReturn || hasInternalImpossible);
        const coarseBounce = allCoarse && distinctFixes <= 2 && elapsed <= 150 &&
          maxRadius <= Math.max(120, maxExcAcc * 2.2);
        const isolatedZeroSpdBounce = allZeroOrLowSpeed && distinctFixes <= 2 && elapsed <= 90 &&
          (excursionSpan <= 25 || hasMidPoint) && avgExcursionKmh >= 16;

        // Preserve plausible crisp same-provider moving excursions with real Doppler speeds.
        const genuineCrispMovingTrip = !impossibleDeparture && !impossibleReturn && !hasInternalImpossible &&
          !hasProviderChange && !allCoarse && !allZeroOrLowSpeed && excursionSpan > 15 &&
          excursion.every(p => p.speed >= 8 && p.accuracy_meters != null && p.accuracy_meters <= 18);
        const exactDistinct = distinctCount(excursion);
        const maxAllowedDistinct = multiSpikeZeroSpdStarburst ? 12 : extendedIndoorDrift ? 8 : 3;

        if (!genuineCrispMovingTrip && exactDistinct <= maxAllowedDistinct && (
          legacyIsolatedBounce ||
          impossibleExcursionBounce ||
          providerFlipBounce ||
          stationaryStarburstBounce ||
          extendedIndoorDrift ||
          coarseBounce ||
          isolatedZeroSpdBounce
        )) {
          i = j - 1;
        }
        break;
      }
      if ((fix.speed || 0) > 3) allZeroSoFar = false;
      // A single bad edge must not erase a trip with several independent fixes.
      const separation = distance(lastDistinct, fix);
      if (separation > 1500) break;
      if (separation > 25) {
        lastDistinct = fix;
        distinctFixes++;
        const maxDistinctCap = impossibleDeparture && allZeroSoFar ? 13 : (hasRecentCluster && maxRadius <= 110 ? 9 : 4);
        if (distinctFixes >= maxDistinctCap) break;
      }

      // A refresh can land mid-bounce. After a confirmed dwell, hold a
      // lone fast displacement or an impossible departure until corroborated.
      // The next refresh evaluates the original records again, including
      // any held points. The independent lastPing still reports device status.
      if (j === points.length - 1 && maxRadius >= 65 && afterDwell && away.speed <= 3 && fix.speed <= 3) {
        if (impossibleDeparture) return kept;
        if (distinctFixes === 1 && elapsed - departureSeconds <= 10 && departure * 3.6 >= 9 * departureSeconds) {
          // At shift end there may be no future refresh. An independent
          // punch-out or sustained fixes can confirm the destination, but
          // the punch itself is never inserted into the GPS path.
          const endDelay = Date.parse(shiftEnd?.time) - Date.parse(fix.time);
          const corroborated = endDelay >= 0 && endDelay <= 120000 &&
            ((shiftEnd.lat != null && shiftEnd.lng != null && distance(fix, shiftEnd) <= 25) ||
              (elapsed - departureSeconds >= 5 && distance(away, fix) <= 15 &&
                away.accuracy_meters != null && away.accuracy_meters <= 25 &&
                fix.accuracy_meters != null && fix.accuracy_meters <= 25));
          if (!corroborated) return kept;
        }
      }
    }
  }
  return kept;
}

/**
 * Removes invalid coordinates, chronologically sorts waypoints, strips indoor/cell-tower accuracy
 * bounces, and filters impossible teleportation / triangle sawtooth glitches without collapsing stops.
 */
export function stripNoisyGpsOutliers(waypoints, { rejectUnsupportedDetours = false, trackedOnly = false, shiftEnd = null } = {}) {
  if (!Array.isArray(waypoints) || waypoints.length === 0) return [];

  // 1. Validate finite non-zero coordinates and normalize
  const normalized = waypoints
    .filter(p => {
      const lat = Number(p?.lat);
      const lng = Number(p?.lng);
      return (
        !isNaN(lat) &&
        !isNaN(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180 &&
        (Math.abs(lat) > 0.01 || Math.abs(lng) > 0.01)
      );
    })
    .map((p, idx) => ({
      ...p,
      _origIdx: idx,
      lat: Number(p.lat),
      lng: Number(p.lng),
      accuracy_meters: getAccuracyValue(p),
      speed: p.speed != null ? Number(p.speed) : 0,
      isOffline: Boolean(p.isOffline)
    }));

  if (normalized.length === 0) return [];

  // 2. Chronological order
  normalized.sort((a, b) => {
    const tA = a.time ? new Date(a.time).getTime() : 0;
    const tB = b.time ? new Date(b.time).getTime() : 0;
    if (tA !== tB) return tA - tB;
    return a._origIdx - b._origIdx;
  });

  // Never build a zero-time edge between conflicting readings. Prefer the
  // most precise usable fix for each timestamp, independent of arrival order.
  if (trackedOnly) {
    const byTime = new Map();
    for (const point of normalized) {
      const ms = Date.parse(point.time);
      if (!Number.isFinite(ms) || point.accuracy_meters > 300 || point.accuracy_meters < 0) continue;
      const old = byTime.get(ms);
      const accuracy = point.accuracy_meters ?? Infinity;
      const best = old?.accuracy_meters ?? Infinity;
      if (!old || accuracy < best || (accuracy === best &&
          (point.lat < old.lat || (point.lat === old.lat && point.lng < old.lng)))) byTime.set(ms, point);
    }
    normalized.length = 0;
    for (const point of byTime.values()) normalized.push(point);
    if (!normalized.length) return [];
    // A fix from an earlier duty session cannot invalidate the next one.
    if (normalized.some(p => p.sessionIndex !== normalized[0].sessionIndex)) {
      const sessions = [];
      for (const point of normalized) {
        const current = sessions[sessions.length - 1];
        if (!current || current[0].sessionIndex !== point.sessionIndex) sessions.push([point]);
        else current.push(point);
      }
      return sessions.flatMap(group => stripNoisyGpsOutliers(group, {
        rejectUnsupportedDetours, trackedOnly, shiftEnd: group === sessions.at(-1) ? shiftEnd : null
      }));
    }
  }

  // 3. Drop >300m network/IP fixes when acceptable fixes exist
  const under300 = normalized.filter(p => p.accuracy_meters == null || p.accuracy_meters <= 300);
  let valid = under300.length >= 2 || (normalized.length === 1 && under300.length === 1) ? under300 : normalized;
  if (trackedOnly && rejectUnsupportedDetours) valid = removePlaybackBounces(valid, shiftEnd);

  if (rejectUnsupportedDetours) {
    // Some network fixes claim 15–25m accuracy and zero speed during a moving
    // 4m GPS trace. Compare them with time-bracketing GPS fixes, rather than
    // snapping to the nearest fix (which can itself create backwards travel).
    const sharp = valid.filter(point => point.accuracy_meters != null && point.accuracy_meters <= 8 && Number.isFinite(Date.parse(point.time)));
    let cursor = 0;
    valid = valid.filter(point => {
      const time = Date.parse(point.time);
      while (cursor < sharp.length && Date.parse(sharp[cursor].time) <= time) cursor++;
      const before = sharp[cursor - 1];
      const after = before && Date.parse(before.time) === time ? before : sharp[cursor];
      if (!before || !after || !Number.isFinite(time) || point.accuracy_meters == null ||
          point.accuracy_meters < Math.max(12, 3 * Math.max(before.accuracy_meters, after.accuracy_meters)) ||
          point.speed > 3 || Math.max(before.speed, after.speed) <= 5) return true;
      const start = Date.parse(before.time);
      const end = Date.parse(after.time);
      if (time - start > 30000 || end - time > 30000) return true;
      const fraction = end > start ? (time - start) / (end - start) : 0;
      const expectedLat = before.lat + (after.lat - before.lat) * fraction;
      const expectedLng = before.lng + (after.lng - before.lng) * fraction;
      return haversineMeters(point.lat, point.lng, expectedLat, expectedLng) <= Math.max(25, point.accuracy_meters * 1.5);
    });
  }

  // 4. Drop displaced indoor/cell-tower jumps, while preserving same-spot (<=35m) timestamps:
  //    a) >80m blurry fixes when a crisp <=35m GPS lock exists within +/-5 mins
  //    b) >30m network fixes when a sharp <=20m GPS lock exists within +/-30s (prevents side-street driving spikes)
  const findNearestCrispAnchor = (p, idx, maxAcc, maxWindowMs) => {
    const tP = new Date(p.time).getTime();
    let best = null;
    let bestDt = Infinity;
    for (let j = 0; j < valid.length; j++) {
      if (j === idx) continue;
      const q = valid[j];
      if (q.accuracy_meters == null || q.accuracy_meters > maxAcc || !q.time) continue;
      const dt = Math.abs(new Date(q.time).getTime() - tP);
      if (dt <= maxWindowMs && dt < bestDt) {
        bestDt = dt;
        best = q;
      }
    }
    return best;
  };

  const withoutCoarseBounces = [];
  for (let idx = 0; idx < valid.length; idx++) {
    const p = valid[idx];
    const acc = p.accuracy_meters;
    if (acc == null || !p.time) {
      withoutCoarseBounces.push(p);
      continue;
    }

    const crispAnchor =
      (acc > 30 ? findNearestCrispAnchor(p, idx, 20, 30000) : null) ||
      (acc > 80 ? findNearestCrispAnchor(p, idx, 35, 300000) : null);

    if (crispAnchor) {
      const distFromAnchor = haversineMeters(p.lat, p.lng, crispAnchor.lat, crispAnchor.lng);
      if (distFromAnchor > 35) {
        continue; // Spatial bounce/spike — drop completely
      }
      // Same physical spot (<=35m): preserve timestamp for accurate dwell duration using crisp coordinates
      withoutCoarseBounces.push({
        ...p,
        lat: crispAnchor.lat,
        lng: crispAnchor.lng,
        accuracy_meters: crispAnchor.accuracy_meters
      });
      continue;
    }

    withoutCoarseBounces.push(p);
  }
  if (withoutCoarseBounces.length >= 1) valid = withoutCoarseBounces;

  // 5a. Drop single-point sawtooth / cell-tower V-detour glitches between accurate points
  const sawtoothFree = [];
  for (let i = 0; i < valid.length; i++) {
    const cur = valid[i];
    if (sawtoothFree.length > 0 && i + 1 < valid.length) {
      const prev = sawtoothFree[sawtoothFree.length - 1];
      const next = valid[i + 1];
      const dPrevCur = haversineMeters(prev.lat, prev.lng, cur.lat, cur.lng);
      const dCurNext = haversineMeters(cur.lat, cur.lng, next.lat, next.lng);
      const dPrevNext = haversineMeters(prev.lat, prev.lng, next.lat, next.lng);
      const dtWindowSec =
        prev.time && next.time
          ? Math.max(0, (new Date(next.time).getTime() - new Date(prev.time).getTime()) / 1000)
          : 60;
      const curAcc = cur.accuracy_meters ?? 25;
      const anchorMaxAcc = Math.max(prev.accuracy_meters ?? 25, next.accuracy_meters ?? 25);
      const isShortWindowJump = dtWindowSec <= 45 && dPrevCur + dCurNext > dPrevNext * 1.55 + 70;
      const curIsLowerQuality = curAcc > anchorMaxAcc * 1.5 || (cur.speed === 0 && (prev.speed > 10 || next.speed > 10));
      if (isShortWindowJump && curIsLowerQuality) {
        continue;
      }
    }
    sawtoothFree.push(cur);
  }
  valid = sawtoothFree;

  // 5b. Filter impossible teleportation spikes (>130 km/h over >250m within 5m, or >140 km/h over >60m within 30s)
  const spikeFree = [valid[0]];
  for (let i = 1; i < valid.length; i++) {
    const prev = spikeFree[spikeFree.length - 1];
    const cur = valid[i];
    const dist = haversineMeters(prev.lat, prev.lng, cur.lat, cur.lng);
    const dtSec =
      prev.time && cur.time
        ? Math.max(0, (new Date(cur.time).getTime() - new Date(prev.time).getTime()) / 1000)
        : 60;
    const spdKmh = dtSec > 0 ? (dist / dtSec) * 3.6 : dist > 50 ? 999 : 0;
    if ((dist > 250 && spdKmh > 130 && dtSec < 300) || (dist > 60 && spdKmh > 140 && dtSec < 30)) {
      continue;
    }
    spikeFree.push(cur);
  }

  return spikeFree.map(({ _origIdx, ...rest }) => rest);
}

/**
 * Cleans raw GPS points and collapses stationary drift (<32m) to sharpest anchor while keeping entry & departure timestamps.
 */
export function filterRouteNoiseAndCoarseJumps(waypoints, { rejectUnsupportedDetours = false } = {}) {
  const spikeFree = stripNoisyGpsOutliers(waypoints, { rejectUnsupportedDetours });
  return collapseStationaryPoints(spikeFree);
}

// Slow walks often advance by less than the stationary radius per sample.
// Protect a run only when its fixes progress consistently in one direction.
function walkingSteps(points) {
  const moving = new Set();
  for (let i = 0; i + 1 < points.length; i++) {
    const origin = points[i];
    if (origin.accuracy_meters != null && origin.accuracy_meters > 45) continue;
    let path = 0;
    for (let j = i + 1; j < points.length && j <= i + 12; j++) {
      const prev = points[j - 1], current = points[j];
      if (current.accuracy_meters != null && current.accuracy_meters > 45) break;
      const step = haversineMeters(prev.lat, prev.lng, current.lat, current.lng);
      if (step < 1 || step > 45 || Date.parse(current.time) - Date.parse(origin.time) > 300000) break;
      path += step;
      const direct = haversineMeters(origin.lat, origin.lng, current.lat, current.lng);
      if (direct < path * 0.85) break;
      if (direct >= 30 && j - i >= 2 && (current.speed >= 3 || origin.speed >= 3 || j - i >= 3)) {
        for (let k = i + 1; k <= j; k++) moving.add(k);
        break;
      }
    }
  }
  return moving;
}

function collapseStationaryPoints(spikeFree, timed = false) {
  if (spikeFree.length === 0) return [];

  // 6. Collapse stationary drift (<32m, or <=65m indoor/compound bounce that returns cleanly without real travel)
  const movingSteps = timed ? walkingSteps(spikeFree) : null;
  const collapsed = [];
  let cluster = [spikeFree[0]];
  let anchor = spikeFree[0];

  for (let i = 1; i < spikeFree.length; i++) {
    const cur = spikeFree[i];
    const curAcc = getAccuracyValue(cur);
    const anchorAcc = getAccuracyValue(anchor);
    const curSpeed = Number(cur.speed || 0);
    const anchorSpeed = Number(anchor.speed || 0);
    const clusterOrigin = cluster[0];
    const distFromAnchor = haversineMeters(anchor.lat, anchor.lng, cur.lat, cur.lng);
    const distFromOrigin = haversineMeters(clusterOrigin.lat, clusterOrigin.lng, cur.lat, cur.lng);
    const anchorHasReliableFix = anchorAcc == null || anchorAcc <= 25;
    const curHasReliableFix = curAcc == null || curAcc <= 25;
    const anchorIsMoving = anchorHasReliableFix && anchorSpeed >= 8;
    const curIsMovingAway = curHasReliableFix && curSpeed >= 8 && distFromAnchor > 10;

    let isStationaryCompoundOscillation = false;
    if (
      !anchorIsMoving &&
      !curIsMovingAway &&
      distFromAnchor > 32 &&
      distFromAnchor <= 65 &&
      (curSpeed <= 3 || (curAcc != null && curAcc >= 20 && curSpeed <= 12))
    ) {
      const curMs = cur.time ? new Date(cur.time).getTime() : 0;
      let maxLookaheadDist = distFromAnchor;
      let returnsNearAnchor = false;
      for (let k = i + 1; k < Math.min(spikeFree.length, i + 5); k++) {
        const fut = spikeFree[k];
        const futMs = fut.time ? new Date(fut.time).getTime() : curMs;
        if (curMs && futMs && futMs - curMs > 5 * 60 * 1000) break;
        const dFut = haversineMeters(anchor.lat, anchor.lng, fut.lat, fut.lng);
        if (dFut > maxLookaheadDist) maxLookaheadDist = dFut;
        if (maxLookaheadDist > 85) break;
        if (dFut <= 32) {
          returnsNearAnchor = true;
          break;
        }
      }
      isStationaryCompoundOscillation = returnsNearAnchor && maxLookaheadDist <= 85;
      // A final bounce to an already observed position has no future
      // reading to confirm the return. Require repeated low-speed fixes.
      if (timed && !returnsNearAnchor && curSpeed < 3 && cluster.length >= 3) {
        isStationaryCompoundOscillation = cluster.slice(-5, -1).some(p =>
          p.speed < 3 && haversineMeters(p.lat, p.lng, cur.lat, cur.lng) <= 10);
      }
    }

    let isCoarseIndoorDrift = false;
    const isCoarseIndoorFix =
      (curAcc != null && curAcc > 45) ||
      (anchorAcc != null && anchorAcc > 45 && curAcc != null && curAcc > 35);
    if (!anchorIsMoving && !curIsMovingAway && isCoarseIndoorFix) {
      const uncertaintyRadius = Math.min(185, Math.max(45, (curAcc || 0) * 1.15, (anchorAcc || 0) * 1.15));
      if (distFromAnchor <= uncertaintyRadius && distFromOrigin <= Math.min(200, uncertaintyRadius + 30)) {
        const curMs = cur.time ? new Date(cur.time).getTime() : 0;
        let escaping = false;
        for (let k = i + 1; k < Math.min(spikeFree.length, i + 6); k++) {
          const fut = spikeFree[k];
          const futMs = fut.time ? new Date(fut.time).getTime() : curMs;
          if (curMs && futMs && futMs - curMs > 5 * 60 * 1000) break;
          const futAcc = getAccuracyValue(fut);
          const dFut = haversineMeters(anchor.lat, anchor.lng, fut.lat, fut.lng);
          if ((futAcc != null && futAcc <= 35 && dFut > 120) || dFut > 220) {
            escaping = true;
            break;
          }
        }
        isCoarseIndoorDrift = !escaping;
      }
    }

    const staysStationary =
      !movingSteps?.has(i) &&
      (!anchorIsMoving || (timed && distFromAnchor <= 10 && curSpeed < 3)) &&
      !curIsMovingAway &&
      ((distFromAnchor <= 32 && distFromOrigin <= 45 && (curSpeed <= 5 || distFromAnchor <= 25)) ||
        isStationaryCompoundOscillation ||
        isCoarseIndoorDrift);

    if (staysStationary) {
      cluster.push(cur);
      const upgradingBlurryAnchor =
        anchorAcc != null && anchorAcc > 45 && curAcc != null && curAcc <= 35 && curAcc < anchorAcc;
      if (
        upgradingBlurryAnchor ||
        (distFromAnchor <= 32 &&
          distFromOrigin <= 15 &&
          curAcc != null &&
          (anchorAcc == null || curAcc < anchorAcc))
      ) {
        anchor = cur;
      }
    } else {
      emitCollapsedCluster(cluster, collapsed, timed);
      cluster = [cur];
      anchor = cur;
    }
  }
  emitCollapsedCluster(cluster, collapsed, timed);

  return collapsed;
}

/**
 * Aligns snapped OSRM road coordinates monotonically back to trip waypoints
 * so each road vertex keeps accurate segment timing, calculated speed, and offline-sync flags.
 */
export function alignSnappedSegmentToWaypoints(stitchedCoords, tripPoints) {
  if (!Array.isArray(stitchedCoords) || stitchedCoords.length < 2 || !Array.isArray(tripPoints) || tripPoints.length < 2) {
    return tripPoints || [];
  }

  const N = stitchedCoords.length;
  const M = tripPoints.length;
  const cumDist = new Array(N).fill(0);
  for (let j = 1; j < N; j++) {
    cumDist[j] =
      cumDist[j - 1] +
      haversineMeters(stitchedCoords[j - 1][1], stitchedCoords[j - 1][0], stitchedCoords[j][1], stitchedCoords[j][0]);
  }

  const anchors = new Array(M).fill(0);
  anchors[0] = 0;
  anchors[M - 1] = N - 1;
  for (let i = 1; i < M - 1; i++) {
    let bestIdx = anchors[i - 1];
    let bestDist = Infinity;
    for (let k = anchors[i - 1]; k < N; k++) {
      const d = haversineMeters(tripPoints[i].lat, tripPoints[i].lng, stitchedCoords[k][1], stitchedCoords[k][0]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = k;
      }
      if (bestDist < 50 && d > 200) break;
    }
    anchors[i] = Math.max(anchors[i - 1], bestIdx);
  }

  const snappedPolyline = [];
  let lastEmitted = -1;
  for (let i = 0; i < M - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    const t1 = tripPoints[i].time ? new Date(tripPoints[i].time).getTime() : Date.now();
    const t2 = tripPoints[i + 1].time ? new Date(tripPoints[i + 1].time).getTime() : t1;
    const gapMs = Math.max(0, t2 - t1);
    const segIsOffline = Boolean(tripPoints[i + 1].isOffline);
    const segDist = Math.max(0, cumDist[b] - cumDist[a]);
    const calcSpeed =
      gapMs > 2000 && segDist > 10
        ? Math.min(Math.round((segDist / (gapMs / 1000)) * 3.6), 120)
        : Math.max(0, Math.round(Number(tripPoints[i + 1].speed || tripPoints[i].speed || 0)));

    const startK = Math.max(a, lastEmitted + 1);
    const endK = i === M - 2 ? b : Math.max(a, b - 1);
    for (let k = startK; k <= endK; k++) {
      const frac = segDist > 0 ? Math.min(1, Math.max(0, (cumDist[k] - cumDist[a]) / segDist)) : 0;
      snappedPolyline.push({
        lat: stitchedCoords[k][1],
        lng: stitchedCoords[k][0],
        time: new Date(t1 + frac * gapMs).toISOString(),
        speed: calcSpeed,
        isSnapped: true,
        isOffline: k === 0 ? Boolean(tripPoints[0].isOffline) : segIsOffline,
        isBlindGap: k === 0 ? Boolean(tripPoints[0].isBlindGap) : false
      });
      lastEmitted = k;
    }
  }

  return snappedPolyline.length >= 2 ? snappedPolyline : tripPoints;
}

const osrmChunkCache = new Map();

function pointToPolylineDistanceMeters(lat, lng, coords) {
  if (!Array.isArray(coords) || coords.length === 0) return Infinity;
  const cosLat = Math.cos((Number(lat) * Math.PI) / 180);
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * cosLat;
  if (coords.length === 1) {
    const dy = (Number(coords[0][1]) - Number(lat)) * metersPerDegLat;
    const dx = (Number(coords[0][0]) - Number(lng)) * metersPerDegLng;
    return Math.hypot(dx, dy);
  }
  let best = Infinity;
  for (let i = 1; i < coords.length; i++) {
    const ax = (Number(coords[i - 1][0]) - Number(lng)) * metersPerDegLng;
    const ay = (Number(coords[i - 1][1]) - Number(lat)) * metersPerDegLat;
    const bx = (Number(coords[i][0]) - Number(lng)) * metersPerDegLng;
    const by = (Number(coords[i][1]) - Number(lat)) * metersPerDegLat;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq)) : 0;
    const dist = Math.hypot(ax + t * dx, ay + t * dy);
    if (dist < best) best = dist;
  }
  return best;
}

function rememberOsrmChunk(cacheKey, value) {
  if (osrmChunkCache.size >= 150) {
    const oldestKey = osrmChunkCache.keys().next().value;
    if (oldestKey !== undefined) osrmChunkCache.delete(oldestKey);
  }
  osrmChunkCache.set(cacheKey, value);
}

async function fetchOsrmMatchChunk(chunk, { wideFallback = false, rejectUnsupportedDetours = false } = {}) {
  if (!Array.isArray(chunk) || chunk.length < 2) return null;

  const minRad = wideFallback ? 28 : 15;
  const maxRad = wideFallback ? 45 : 35;
  const defRad = wideFallback ? '35' : '24';

  const coordStr = chunk.map(p => `${Number(p.lng).toFixed(6)},${Number(p.lat).toFixed(6)}`).join(';');
  const radiusStr = chunk
    .map(p => {
      const acc = p.accuracy_meters != null ? Number(p.accuracy_meters) : NaN;
      if (isNaN(acc) || acc <= 0) return defRad;
      return String(Math.min(Math.max(Math.round(acc + 4), minRad), maxRad));
    })
    .join(';');

  const cacheKey = `${rejectUnsupportedDetours ? 'guarded-v4:' : ''}${wideFallback ? 'W' : 'T'}:${coordStr}|${radiusStr}`;
  if (osrmChunkCache.has(cacheKey)) {
    return osrmChunkCache.get(cacheKey);
  }

  const matchUrl = `https://router.project-osrm.org/match/v1/driving/${coordStr}?overview=full&geometries=geojson&gaps=ignore&tidy=false&radiuses=${radiusStr}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(matchUrl, { headers: { Accept: 'application/json' }, signal: controller.signal });
    clearTimeout(timeoutId);
    const json = await res.json().catch(() => null);

    // Public OSRM /match caps tracepoints (currently 10): automatically bisect if TooBig ever triggers
    if (json?.code === 'TooBig' && chunk.length > 3) {
      const mid = Math.ceil(chunk.length / 2);
      const left = await fetchOsrmMatchChunk(chunk.slice(0, mid), { wideFallback, rejectUnsupportedDetours });
      const right = await fetchOsrmMatchChunk(chunk.slice(mid - 1), { wideFallback, rejectUnsupportedDetours });
      if (!left || !right) return null;
      return {
        coords: left.coords.concat(right.coords.slice(1)),
        distance: left.distance + right.distance
      };
    }

    // Retry once with wider snap radius only if tight colony-precision matching reports NoMatch/NoSegment
    if (!wideFallback && (json?.code === 'NoMatch' || json?.code === 'NoSegment')) {
      return fetchOsrmMatchChunk(chunk, { wideFallback: true, rejectUnsupportedDetours });
    }

    if (!res.ok || json?.code !== 'Ok' || !Array.isArray(json.matchings) || json.matchings.length === 0) {
      return null;
    }

    let coords = [];
    let distance = 0;
    for (const matching of json.matchings) {
      const road = matching.geometry?.coordinates;
      if (!road || road.length < 2) continue;
      distance += Number(matching.distance || 0);
      coords = coords.length === 0 ? road : coords.concat(road.slice(1));
    }
    if (coords.length >= 2) {
      if (rejectUnsupportedDetours) {
        const recordedDistance = chunk.slice(1).reduce((sum, point, index) =>
          sum + haversineMeters(chunk[index].lat, chunk[index].lng, point.lat, point.lng), 0);
        const lowConfidence = json.matchings.some(matching =>
          matching.confidence != null && Number(matching.confidence) < 0.1);
        // A short divided-road chunk can contain an invented out-and-back while the
        // whole-trip distance still passes the legacy sanity limit. Prefer the GPS
        // trace when the added road travel has no reliable matching evidence.
        if ((lowConfidence && distance > recordedDistance * 1.25 + 60) ||
            distance > recordedDistance * 1.65 + 100) return null;

        // Wrong-side / divided-carriageway lateral guard:
        // OSRM `driving` enforces car one-way rules and forces wrong-side two-wheeler or
        // service-lane riders laterally across a divider (>=12-18m) onto the opposite lane.
        // When crisp moving GPS points prove the actual side ridden, preserve raw GPS geometry.
        const crispMovingPts = chunk.filter(
          (p) => p?.accuracy_meters != null && Number(p.accuracy_meters) <= 18 && Number(p.speed || 0) >= 10
        );
        if (crispMovingPts.length >= 2) {
          let sumShift = 0;
          let minShift = Infinity;
          let shifted13Count = 0;
          for (const pt of crispMovingPts) {
            const perpMeters = pointToPolylineDistanceMeters(pt.lat, pt.lng, coords);
            sumShift += perpMeters;
            if (perpMeters < minShift) minShift = perpMeters;
            if (perpMeters >= 13) shifted13Count++;
          }
          const avgShift = sumShift / crispMovingPts.length;
          const sustainedWrongSide =
            crispMovingPts.length >= 3
              ? avgShift >= 14 && shifted13Count >= Math.ceil(crispMovingPts.length * 0.6)
              : minShift >= 15 && avgShift >= 16;
          if (sustainedWrongSide) {
            return null;
          }
        }
      }
      const result = { coords, distance };
      rememberOsrmChunk(cacheKey, result);
      return result;
    }
    return null;
  } catch (_) {
    clearTimeout(timeoutId);
    return null;
  }
}

async function snapContinuousTripToRoad(tripPoints, { rejectUnsupportedDetours = false, movementOnly = false } = {}) {
  // Collapse exact 0m entry/exit stationary points before OSRM matching, then restore entry timestamp
  const prefixPoints = [];
  let movingStartIdx = 0;
  while (
    !movementOnly && movingStartIdx + 1 < tripPoints.length &&
    haversineMeters(
      tripPoints[movingStartIdx].lat,
      tripPoints[movingStartIdx].lng,
      tripPoints[movingStartIdx + 1].lat,
      tripPoints[movingStartIdx + 1].lng
    ) < 5
  ) {
    prefixPoints.push({
      ...tripPoints[movingStartIdx],
      isSnapped: false,
      isBlindGap: movingStartIdx === 0 ? Boolean(tripPoints[0].isBlindGap) : false
    });
    movingStartIdx++;
  }

  let movingPts = tripPoints.slice(movingStartIdx);
  if (movingPts.length < 2) {
    return {
      points: tripPoints.map((p, idx) => ({ ...p, isSnapped: false, isBlindGap: idx === 0 ? Boolean(p.isBlindGap) : false })),
      distanceMeters: 0,
      snapped: false
    };
  }

  let rawDist = 0;
  for (let i = 1; i < movingPts.length; i++) {
    rawDist += haversineMeters(movingPts[i - 1].lat, movingPts[i - 1].lng, movingPts[i].lat, movingPts[i].lng);
  }

  if (rawDist < 30) {
    return {
      points: tripPoints.map((p, idx) => ({ ...p, isSnapped: false, isBlindGap: idx === 0 ? Boolean(p.isBlindGap) : false })),
      distanceMeters: 0,
      snapped: false
    };
  }

  // Preserve final dwell timestamps without pulling the arrival anchor out of OSRM trace
  // (keeps street-corner road geometry intact instead of drawing a diagonal shortcut across buildings).
  const trailingDwells = [];
  const endAnchor = movingPts[movingPts.length - 1];
  const endIsStationaryArrival =
    Number(endAnchor?.speed || 0) <= 5 &&
    (endAnchor?.accuracy_meters == null || Number(endAnchor.accuracy_meters) <= 35);
  if (!movementOnly && endIsStationaryArrival) {
    while (
      movingPts.length > 3 &&
      Number(movingPts[movingPts.length - 2]?.speed || 0) <= 5 &&
      haversineMeters(
        movingPts[movingPts.length - 2].lat,
        movingPts[movingPts.length - 2].lng,
        movingPts[movingPts.length - 1].lat,
        movingPts[movingPts.length - 1].lng
      ) <= 15
    ) {
      const last = movingPts.pop();
      trailingDwells.unshift({ ...last, isSnapped: false, isBlindGap: false });
    }
  }

  // Deduplicate adjacent <6m stops before chunking so OSRM's 10-point trace slots focus on moving geometry
  const condensedForMatch = [movingPts[0]];
  for (let i = 1; i < movingPts.length; i++) {
    const prev = condensedForMatch[condensedForMatch.length - 1];
    const isLast = i === movingPts.length - 1;
    if (isLast || haversineMeters(prev.lat, prev.lng, movingPts[i].lat, movingPts[i].lng) >= 6) {
      condensedForMatch.push(movingPts[i]);
    }
  }

  const chunkSize = 10;
  const chunks = [];
  if (condensedForMatch.length <= chunkSize) {
    chunks.push(condensedForMatch);
  } else {
    for (let i = 0; i < condensedForMatch.length - 1; i += chunkSize - 1) {
      chunks.push(condensedForMatch.slice(i, i + chunkSize));
      if (i + chunkSize >= condensedForMatch.length) break;
    }
  }

  let stitchedCoords = [];
  let totalSnappedDist = 0;
  const validChunks = chunks.filter(c => c.length >= 2);
  const chunkResults = new Array(validChunks.length);
  const CONCURRENCY = 4;
  for (let b = 0; b < validChunks.length; b += CONCURRENCY) {
    const batch = validChunks.slice(b, b + CONCURRENCY);
    const resolved = await Promise.all(batch.map(ch => fetchOsrmMatchChunk(ch, { rejectUnsupportedDetours })));
    for (let k = 0; k < resolved.length; k++) {
      chunkResults[b + k] = resolved[k];
    }
  }

  if (rejectUnsupportedDetours && chunkResults.some(result => !result)) {
    // Retain verified road geometry in the other chunks. A bad match must not
    // turn the whole trip into straight GPS chords through buildings.
    const indices = new Map(movingPts.map((point, index) => [point, index]));
    const points = [];
    let distanceMeters = 0;
    let snapped = false;
    for (let i = 0; i < validChunks.length; i++) {
      const chunk = validChunks[i];
      const source = movingPts.slice(indices.get(chunk[0]), indices.get(chunk[chunk.length - 1]) + 1);
      const matched = chunkResults[i];
      const segment = matched
        ? alignSnappedSegmentToWaypoints(matched.coords, source)
        : source.map((point, idx) => ({
            ...point,
            isSnapped: false,
            isBlindGap: i === 0 && idx === 0 && prefixPoints.length === 0 ? Boolean(point.isBlindGap) : false
          }));
      points.push(...segment.slice(i === 0 ? 0 : 1));
      distanceMeters += matched ? matched.distance : source.slice(1).reduce((sum, point, index) =>
        sum + haversineMeters(source[index].lat, source[index].lng, point.lat, point.lng), 0);
      snapped ||= Boolean(matched);
    }
    const arrival = points[points.length - 1];
    const dwells = trailingDwells.map(point => ({ ...point, lat: arrival.lat, lng: arrival.lng, isSnapped: Boolean(arrival.isSnapped), isBlindGap: false, speed: 0 }));
    return { points: [...prefixPoints, ...points, ...dwells], distanceMeters, snapped };
  }

  for (const matched of chunkResults) {
    if (!matched) {
      // Do NOT fall back to OSRM /route (prevents fabricating turn-by-turn detours the user never drove)
      return {
        points: tripPoints.map((p, idx) => ({ ...p, isSnapped: false, isBlindGap: idx === 0 ? Boolean(p.isBlindGap) : false })),
        distanceMeters: rawDist,
        snapped: false
      };
    }
    totalSnappedDist += matched.distance;
    stitchedCoords = stitchedCoords.length === 0 ? matched.coords : stitchedCoords.concat(matched.coords.slice(1));
  }

  // Sanity guard against OSRM carriageway-flip U-turn loops
  const maxAllowedSnappedDist = Math.max(rawDist * 2.2 + 250, rawDist + 600);
  if (stitchedCoords.length < 2 || totalSnappedDist <= 0 || totalSnappedDist > maxAllowedSnappedDist) {
    return {
      points: tripPoints.map((p, idx) => ({ ...p, isSnapped: false, isBlindGap: idx === 0 ? Boolean(p.isBlindGap) : false })),
      distanceMeters: rawDist,
      snapped: false
    };
  }

  const aligned = alignSnappedSegmentToWaypoints(stitchedCoords, movingPts);
  const snappedEnd = aligned[aligned.length - 1];
  const snappedTrailingDwells =
    snappedEnd && trailingDwells.length > 0
      ? trailingDwells.map(sp => ({
          ...sp,
          lat: snappedEnd.lat,
          lng: snappedEnd.lng,
          isSnapped: Boolean(snappedEnd.isSnapped),
          isBlindGap: false,
          speed: 0
        }))
      : trailingDwells;

  return {
    points: [...prefixPoints, ...aligned, ...snappedTrailingDwells],
    distanceMeters: totalSnappedDist,
    snapped: true
  };
}

// Keep the sampling clock independent of map matching. A repeated road
// vertex may represent several minutes of GPS readings at the same place.
async function matchPlaybackTrip(trip, options) {
  const anchors = collapseStationaryPoints(trip, true);
  const points = [];
  const intervals = [];
  let distanceMeters = 0;
  let snapped = false;
  let start = 0;

  function record(type, from, to, meters = 0, synced = false) {
    const fromMs = Date.parse(from.time);
    const toMs = Date.parse(to.time);
    if (!(toMs > fromMs)) return;
    const isStationaryType = type === 'stoppage' || type === 'low_movement';
    const prev = intervals.length > 0 ? intervals[intervals.length - 1] : null;
    if (
      isStationaryType &&
      prev &&
      (prev.type === 'stoppage' || prev.type === 'low_movement') &&
      Date.parse(prev.endTime) === fromMs &&
      haversineMeters(prev.lat, prev.lng, from.lat, from.lng) < 65
    ) {
      prev.endTime = to.time;
      prev.offlineRecorded = Boolean(prev.offlineRecorded || synced);
      if (toMs - Date.parse(prev.startTime) >= 300000) {
        prev.type = 'stoppage';
      }
      return;
    }
    intervals.push({ type, startTime: from.time, endTime: to.time,
      lat: from.lat, lng: from.lng, distanceMeters: meters, offlineRecorded: synced });
  }

  async function finishRun(end) {
    if (end === start) return;
    const source = anchors.slice(start, end + 1);
    const first = source[0], last = source[source.length - 1];
    const movedSamples = source.slice(1);
    const allBlurryMoved =
      movedSamples.length > 0 &&
      movedSamples.every(p => p.accuracy_meters != null && p.accuracy_meters >= 35);
    if (allBlurryMoved) {
      const maxAcc = Math.max(...movedSamples.map(p => Number(p.accuracy_meters || 0)));
      const maxSpread = Math.max(...movedSamples.map(p => haversineMeters(first.lat, first.lng, p.lat, p.lng)));
      const netDisp = haversineMeters(first.lat, first.lng, last.lat, last.lng);
      const maxUncertainty = Math.min(185, maxAcc * 1.35);
      if (maxSpread <= maxUncertainty && netDisp <= Math.max(45, maxAcc * 1.15)) {
        const synced = movedSamples.some(p => p.isOffline && !p.isBlindGap);
        record('low_movement', first, last, 0, synced);
        if (!points.length) points.push({ ...first, isBlindGap: false });
        const loc = points[points.length - 1];
        points.push({ ...last, lat: loc.lat, lng: loc.lng, isSnapped: false, isBlindGap: false, speed: 0 });
        return;
      }
    }
    const rawHopDist = source.slice(1).reduce((sum, p, i) =>
      sum + haversineMeters(source[i].lat, source[i].lng, p.lat, p.lng), 0);
    const refPt = points.length ? points[points.length - 1] : first;
    const maxRadiusFromRef = Math.max(
      ...source.map(p => haversineMeters(refPt.lat, refPt.lng, p.lat, p.lng))
    );
    const netDispFromRef = haversineMeters(refPt.lat, refPt.lng, last.lat, last.lng);
    const netRunDisp = haversineMeters(first.lat, first.lng, last.lat, last.lng);
    const maxSampleSpeed = Math.max(...source.map(p => Number(p.speed || 0)));
    const runSec = Math.max(1, (Date.parse(last.time) - Date.parse(first.time)) / 1000);
    const avgHopKmh = (rawHopDist / runSec) * 3.6;
    const isStationaryIndoorBounce =
      (maxRadiusFromRef < 65 &&
        netDispFromRef < 45 &&
        netRunDisp < 45 &&
        maxSampleSpeed < 5) ||
      (maxRadiusFromRef < 85 &&
        netDispFromRef < 45 &&
        netRunDisp < 45 &&
        avgHopKmh < 6 &&
        maxSampleSpeed < 10);
    if ((rawHopDist < 65 && maxRadiusFromRef < 65) || isStationaryIndoorBounce) {
      const synced = movedSamples.some(p => p.isOffline && !p.isBlindGap);
      record('low_movement', first, last, 0, synced);
      if (!points.length) points.push({ ...first, isBlindGap: false });
      const loc = points[points.length - 1];
      points.push({ ...last, lat: loc.lat, lng: loc.lng, isSnapped: false, isBlindGap: false, speed: 0 });
      return;
    }
    const match = await snapContinuousTripToRoad(source, { ...options, movementOnly: true });
    const path = match.points;
    const seconds = (Date.parse(last.time) - Date.parse(first.time)) / 1000;
    // A bad road match can create a detour that is impossible in the
    // recorded time. Retain the original fixes in that case.
    const valid = path.length >= 2 && Number.isFinite(match.distanceMeters) &&
      match.distanceMeters * 3.6 <= 130 * seconds &&
      Date.parse(path[0].time) === Date.parse(first.time) &&
      Date.parse(path[path.length - 1].time) === Date.parse(last.time);
    const route = valid ? path : source;
    const meters = valid ? match.distanceMeters : source.slice(1).reduce((sum, p, i) =>
      sum + haversineMeters(source[i].lat, source[i].lng, p.lat, p.lng), 0);
    const travel = meters >= 30;
    const synced = source.slice(1).some(p => p.isOffline && !p.isBlindGap);
    record(travel ? 'travel' : 'low_movement', first, last, travel ? meters : 0, synced);
    if (travel) distanceMeters += meters;
    snapped ||= valid && match.snapped;
    for (let i = points.length ? 1 : 0; i < route.length; i++) {
      points.push({ ...route[i], isBlindGap: false });
    }
  }

  for (let i = 1; i < anchors.length; i++) {
    if (!anchors[i].stationaryEnd) continue;
    await finishRun(i - 1);
    const arrival = anchors[i - 1], departure = anchors[i];
    const stationaryMs = Date.parse(departure.time) - Date.parse(arrival.time);
    record(stationaryMs >= 300000 ? 'stoppage' : 'low_movement', arrival, departure);
    if (!points.length) points.push({ ...arrival, isBlindGap: false });
    // A stop has a real exit time even if both fixes occupy the same pixel.
    const location = points[points.length - 1];
    points.push({ ...departure, lat: location.lat, lng: location.lng, isBlindGap: false, speed: 0 });
    start = i;
  }
  await finishRun(anchors.length - 1);
  if (!points.length) points.push({ ...anchors[0] });
  return { points, intervals, distanceMeters, snapped };
}

/**
 * Full pipeline:
 * - Filters noise, cold-start tower jumps, teleport spikes, and stationary jitter
 * - Splits trips at true blind offline gaps (>5m or >1km without intermediate breadcrumbs)
 * - Snaps ONLY continuous tracked road trips via OSRM /match with detour sanity guard
 * - Connects blind offline gaps directly (no fabricated turn-by-turn road guessing)
 */
export async function snapRouteSegmentsToRoad(waypoints, { rejectUnsupportedDetours = false, trackedOnly = false, precleaned = false } = {}) {
  // Inspect time gaps before collapsing stationary samples. A continuous stop
  // and two isolated pings an hour apart can otherwise look identical.
  const cleaned = trackedOnly
    ? (precleaned ? waypoints : stripNoisyGpsOutliers(waypoints, { rejectUnsupportedDetours, trackedOnly }))
    : filterRouteNoiseAndCoarseJumps(waypoints, { rejectUnsupportedDetours });
  if (cleaned.length < 2) {
    return {
      polyline: cleaned,
      ...(trackedOnly ? { intervals: [] } : {}),
      totalDistanceMeters: 0,
      trackedRoadMeters: 0,
      offlineGapMeters: 0,
      snapped: false,
      hasSnappedRoad: false,
      routeCleaned: true
    };
  }

  // Partition into continuous tracked segments separated by blind offline jumps
  const trips = [];
  let curTrip = [{ ...cleaned[0], isBlindGap: false }];

  for (let i = 1; i < cleaned.length; i++) {
    const prev = cleaned[i - 1];
    const cur = cleaned[i];
    const stepDist = haversineMeters(prev.lat, prev.lng, cur.lat, cur.lng);
    const stepSec =
      prev.time && cur.time
        ? Math.max(0, (new Date(cur.time).getTime() - new Date(prev.time).getTime()) / 1000)
        : 60;

    // A >5m time gap with movement >=30m OR >1km single-hop jump has no recorded intermediate road
    const breakBetweenShifts = trackedOnly && cur.sessionIndex !== prev.sessionIndex;
    const implausible = trackedOnly && stepSec <= 300 && stepDist >= 30 && (stepSec <= 0 || stepDist * 3.6 > 130 * stepSec);
    const isBlindGap = breakBetweenShifts || implausible || stepDist > 1000 || (stepSec > 300 && (trackedOnly || stepDist >= 30));

    if (isBlindGap) {
      trips.push(curTrip);
      curTrip = [{ ...cur, isOffline: true, isBlindGap: true,
        ...(breakBetweenShifts ? { offDutyBreak: true } : {}),
        ...(implausible ? { suspectJump: true } : {}) }];
    } else {
      curTrip.push({ ...cur, isBlindGap: false });
    }
  }
  if (curTrip.length > 0) trips.push(curTrip);

  const finalPolyline = [];
  const intervals = [];
  let trackedRoadMeters = 0;
  let offlineGapMeters = 0;
  let hasSnappedRoad = false;

  const snappedTrips = new Array(trips.length);
  const TRIP_CONCURRENCY = 4;
  for (let b = 0; b < trips.length; b += TRIP_CONCURRENCY) {
    const batch = trips.slice(b, b + TRIP_CONCURRENCY);
    const resolved = await Promise.all(batch.map(tr => trackedOnly
      ? matchPlaybackTrip(tr, { rejectUnsupportedDetours })
      : snapContinuousTripToRoad(tr, { rejectUnsupportedDetours })));
    for (let k = 0; k < resolved.length; k++) {
      snappedTrips[b + k] = resolved[k];
    }
  }

  for (let t = 0; t < snappedTrips.length; t++) {
    const snappedSeg = snappedTrips[t];
    const tripPts = snappedSeg?.points || [];
    if (t > 0 && finalPolyline.length > 0 && tripPts.length > 0) {
      const prevEnd = finalPolyline[finalPolyline.length - 1];
      const nextStart = tripPts[0];
      if (trackedOnly) {
        const first = trips[t][0];
        // A matched segment can replace its first coordinate and flags.
        nextStart.isBlindGap = true;
        if (first.offDutyBreak) nextStart.offDutyBreak = true;
        if (first.suspectJump) nextStart.suspectJump = true;
        const last = trips[t - 1][trips[t - 1].length - 1];
        const direct = haversineMeters(last.lat, last.lng, first.lat, first.lng);
        nextStart.gapMeters = first.offDutyBreak || first.suspectJump || direct < 30 ? 0 : direct;
        offlineGapMeters += nextStart.gapMeters;
        if (!first.offDutyBreak) {
          intervals.push({
            type: first.suspectJump ? 'gps_jump' : 'signal_gap',
            startTime: last.time, endTime: first.time, lat: prevEnd.lat, lng: prevEnd.lng
          });
        }
      } else {
        offlineGapMeters += haversineMeters(prevEnd.lat, prevEnd.lng, nextStart.lat, nextStart.lng);
      }
    }

    if (trackedOnly) {
      for (const interval of snappedSeg.intervals) intervals.push(interval);
    }
    trackedRoadMeters += snappedSeg.distanceMeters;
    if (snappedSeg.snapped) hasSnappedRoad = true;

    for (const pt of tripPts) {
      finalPolyline.push(pt);
    }
  }

  // Stitch same-compound stoppage/low_movement intervals split only by a brief (<=5s) gps_jump
  // within 75m of the same anchor so an indoor jump never shatters one stay into multiple pins.
  if (trackedOnly && intervals.length >= 3) {
    const isStay = (item) => item && (item.type === 'stoppage' || item.type === 'low_movement');
    let idx = 0;
    while (idx + 2 < intervals.length) {
      const a = intervals[idx];
      const mid = intervals[idx + 1];
      const b = intervals[idx + 2];
      const midSec = (Date.parse(mid.endTime) - Date.parse(mid.startTime)) / 1000;
      const sameSpot = isStay(a) && mid.type === 'gps_jump' && isStay(b) &&
        midSec >= 0 && midSec <= 5 &&
        haversineMeters(a.lat, a.lng, b.lat, b.lng) <= 75;
      if (sameSpot) {
        const aEndMs = Date.parse(a.endTime);
        const bEndMs = Date.parse(b.endTime);
        const bStartMs = Date.parse(b.startTime);
        // Pin the stitched points between a.end and b.end to the same stationary anchor to eliminate tiny rays.
        const aDur = aEndMs - Date.parse(a.startTime);
        const bDur = bEndMs - bStartMs;
        const anchorLat = bDur > aDur ? b.lat : a.lat;
        const anchorLng = bDur > aDur ? b.lng : a.lng;
        a.lat = anchorLat;
        a.lng = anchorLng;
        a.endTime = b.endTime;
        a.offlineRecorded = Boolean(a.offlineRecorded || b.offlineRecorded);
        if (bEndMs - Date.parse(a.startTime) >= 300000) a.type = 'stoppage';
        for (const pt of finalPolyline) {
          const ptMs = Date.parse(pt.time);
          if (ptMs >= Date.parse(a.startTime) && ptMs <= bEndMs) {
            pt.lat = anchorLat;
            pt.lng = anchorLng;
            pt.isBlindGap = false;
            pt.suspectJump = false;
            pt.speed = 0;
          }
        }
        intervals.splice(idx + 1, 2);
      } else {
        idx++;
      }
    }
  }

  return {
    polyline: finalPolyline,
    ...(trackedOnly ? { intervals } : {}),
    totalDistanceMeters: trackedOnly ? trackedRoadMeters : trackedRoadMeters + offlineGapMeters,
    trackedRoadMeters,
    offlineGapMeters,
    snapped: hasSnappedRoad,
    hasSnappedRoad,
    routeCleaned: true
  };
}
