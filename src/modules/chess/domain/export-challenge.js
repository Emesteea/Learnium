/**
 * Safe challenge export for the mounted Chess module. This downloads the
 * current challenge's module records. It does not restore, replace stores,
 * or read standalone Chess Notebook data.
 */
export function buildChallengeExport({ challenge, notes, entries, sessions, annotations, imports }) {
  return {
    format: "learnium-chess-challenge-export",
    formatVersion: 1,
    createdAt: new Date().toISOString(),
    challengeId: challenge.challengeId,
    notes,
    entries,
    sessions,
    annotations,
    imports,
  };
}

export function downloadChallengeExport(payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `learnium-chess-${payload.challengeId}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
