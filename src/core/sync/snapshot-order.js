export function journalHeadValue(heads, deviceId) {
  return Number(heads?.[deviceId] || 0);
}

export function compareJournalHeads(leftHeads = {}, rightHeads = {}) {
  const devices = new Set([...Object.keys(leftHeads || {}), ...Object.keys(rightHeads || {})]);
  let greater = false;
  let less = false;
  for (const deviceId of devices) {
    const left = journalHeadValue(leftHeads, deviceId);
    const right = journalHeadValue(rightHeads, deviceId);
    if (left > right) greater = true;
    if (left < right) less = true;
  }
  if (greater && less) return "incomparable";
  if (greater) return "newer";
  if (less) return "older";
  return "equal";
}

export function snapshotCoversHeads(snapshotHeads = {}, requiredHeads = {}) {
  for (const [deviceId, seq] of Object.entries(requiredHeads || {})) {
    if (journalHeadValue(snapshotHeads, deviceId) < Number(seq || 0)) {
      return false;
    }
  }
  return true;
}

export function orderSnapshotsByJournalHeads(snapshots) {
  return [...(snapshots || [])].sort((left, right) => {
    const relation = compareJournalHeads(left.journalHeads, right.journalHeads);
    if (relation === "newer") return -1;
    if (relation === "older") return 1;
    return String(left.fileId || left.snapshotId || "").localeCompare(
      String(right.fileId || right.snapshotId || ""),
    );
  });
}

export function selectLatestValidSnapshots(snapshots, keep = 2) {
  const valid = (snapshots || []).filter((snapshot) => snapshot?.valid);
  const ordered = orderSnapshotsByJournalHeads(valid);
  const selected = [];
  for (const snapshot of ordered) {
    if (selected.some((entry) => compareJournalHeads(entry.journalHeads, snapshot.journalHeads) === "newer")) {
      continue;
    }
    selected.push(snapshot);
    if (selected.length >= keep && ordered.every((entry) => {
      const relation = compareJournalHeads(selected[selected.length - 1].journalHeads, entry.journalHeads);
      return relation === "newer" || relation === "equal" || selected.includes(entry);
    })) {
      break;
    }
  }
  if (selected.length < keep) {
    for (const snapshot of ordered) {
      if (!selected.includes(snapshot)) selected.push(snapshot);
      if (selected.length >= keep) break;
    }
  }
  return selected.slice(0, Math.max(keep, 1));
}

export function snapshotsSafeToDelete(validSnapshots, confirmedReplacement) {
  if (!confirmedReplacement?.valid) return [];
  const remaining = (validSnapshots || []).filter(
    (snapshot) => snapshot.fileId !== confirmedReplacement.fileId,
  );
  if (remaining.length === 0) return [];
  const keep = selectLatestValidSnapshots(
    [...remaining, confirmedReplacement],
    2,
  );
  const keepIds = new Set(keep.map((snapshot) => snapshot.fileId));
  keepIds.add(confirmedReplacement.fileId);
  return remaining.filter((snapshot) => {
    if (keepIds.has(snapshot.fileId)) return false;
    const relation = compareJournalHeads(
      confirmedReplacement.journalHeads,
      snapshot.journalHeads,
    );
    return relation === "newer" || relation === "equal";
  });
}

export function checkPackContinuity(snapshotHeads, packs) {
  const byDevice = new Map();
  for (const pack of packs || []) {
    const deviceId = pack.payload?.deviceId || pack.deviceId;
    if (!byDevice.has(deviceId)) byDevice.set(deviceId, []);
    byDevice.get(deviceId).push(pack);
  }
  for (const [deviceId, devicePacks] of byDevice) {
    const ordered = [...devicePacks].sort(
      (left, right) => Number(left.payload?.fromSeq || left.fromSeq || 0) - Number(right.payload?.fromSeq || right.fromSeq || 0),
    );
    let expected = journalHeadValue(snapshotHeads, deviceId) + 1;
    if (snapshotHeads?.[deviceId] == null && ordered[0]) {
      expected = Number(ordered[0].payload?.fromSeq || ordered[0].fromSeq || 1);
    }
    for (const pack of ordered) {
      const fromSeq = Number(pack.payload?.fromSeq || pack.fromSeq || 0);
      const toSeq = Number(pack.payload?.toSeq || pack.toSeq || 0);
      if (fromSeq > expected) {
        return `Journal history for device ${deviceId} is not contiguous at seq ${expected}.`;
      }
      if (toSeq < expected) continue;
      expected = Math.max(expected, toSeq + 1);
    }
  }
  return null;
}
