import { Chess } from "chess.js";
import { DEFAULT_POSITION, parseLine, positionForPgn } from "../chess/pgn.js";

export function startFenFor(entry) {
  if (entry.type === "puzzle" || entry.type === "diagram") return entry.fen;
  if (entry.type === "game") return entry.startFen || positionForPgn(entry.pgn || "");
  return DEFAULT_POSITION;
}

export function pgnFor(entry) {
  if (entry.type === "puzzle") return entry.solutionPgn || "";
  return entry.pgn || "";
}

export function expectedMovesFor(entry) {
  if (entry.type === "diagram" || entry.type === "note" || entry.type === "item") return [];
  const pgn = pgnFor(entry);
  if (!pgn) return [];
  return parseLine(pgn, startFenFor(entry));
}

export function userSideFor(entry) {
  if (entry.type === "puzzle") return entry.solveSide || "white";
  return entry.trainSide || "white";
}

export function createTrainingSession(entry, challengeId, side) {
  const moves = expectedMovesFor(entry);
  const userColor = side === "black" ? "b" : "w";
  return {
    entryId: entry.id,
    challengeId,
    mode: "train",
    side,
    startedAt: new Date().toISOString(),
    completedAt: null,
    status: "in-progress",
    expectedUserMoves: moves.filter((move) => move.color === userColor).length,
    correctFirstTryMoves: 0,
    mistakes: 0,
    moveRecords: [],
    accuracy: 0,
    durationSeconds: 0,
  };
}

export function applyExpectedMove(game, move) {
  return game.move({
    from: move.from,
    to: move.to,
    promotion: move.promotion || undefined,
  });
}

export function movesMatch(played, expected) {
  return (
    played.from === expected.from &&
    played.to === expected.to &&
    (played.promotion || null) === (expected.promotion || null)
  );
}

export function replayMoves(startFen, moves, count) {
  const game = new Chess(startFen);
  for (const move of moves.slice(0, count)) {
    applyExpectedMove(game, move);
  }
  return game;
}
