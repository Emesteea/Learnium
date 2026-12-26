import { Chess } from "chess.js";
import { escapeHtml } from "../../../sdk/index.js";
import { ChessBoard } from "../chess/board.js";
import { commentsFromPgn } from "../chess/pgn.js";
import { sanitizeRichText } from "../domain/sanitize.js";
import {
  applyExpectedMove,
  createTrainingSession,
  expectedMovesFor,
  movesMatch,
  replayMoves,
  startFenFor,
  userSideFor,
} from "../domain/training.js";

export function renderActivityShell({ entry, mode, status, comments, annotations, sessions }) {
  const canTrain = ["puzzle", "line", "game"].includes(entry.type);
  const sessionSummary = sessions
    .filter((session) => session.entryId === entry.id && session.status === "completed")
    .slice(-1)[0];
  return `
    <section class="chess-activity" data-chess-activity data-entry-id="${escapeHtml(entry.id)}">
      <button type="button" data-activity-back>Back to syllabus</button>
      <h2>${escapeHtml(entry.title)}</h2>
      <p class="chess-meta">${escapeHtml(entry.type)}</p>
      <div class="chess-activity-modes">
        ${canTrain ? `<button type="button" data-activity-mode="train">${entry.type === "puzzle" ? "Solve" : "Train"}</button>` : ""}
        ${entry.type !== "note" ? `<button type="button" data-activity-mode="analyse">Analyse</button>` : ""}
        ${entry.type === "note" ? `<button type="button" data-activity-mode="view">View</button>` : ""}
      </div>
      ${
        entry.type === "note"
          ? `<article class="chess-note-view">${sanitizeRichText(entry.content || "")}</article>`
          : `<div class="chess-board-host" data-board-host></div>`
      }
      <p class="chess-activity-status" data-activity-status>${escapeHtml(status || "")}</p>
      ${
        mode === "analyse" && entry.type !== "note"
          ? `<div class="chess-analyse-panel">
              <button type="button" data-analyse-prev>Previous move</button>
              <button type="button" data-analyse-next>Next move</button>
              <form data-comment-form>
                <label>Comment <input name="comment" type="text" /></label>
                <button type="submit">Save comment</button>
              </form>
              <ul>${annotations
                .filter((item) => item.kind !== "marks")
                .map((item) => `<li>${escapeHtml(item.text || "")}</li>`)
                .join("")}</ul>
              ${
                comments.length
                  ? `<p class="chess-meta">PGN comments: ${comments
                      .map((item) => escapeHtml(item.text))
                      .join(" · ")}</p>`
                  : ""
              }
            </div>`
          : ""
      }
      ${
        sessionSummary
          ? `<p class="chess-meta">Last session: ${sessionSummary.accuracy || 0}% first-try accuracy</p>`
          : ""
      }
    </section>
  `;
}

export function createActivityController({
  root,
  challenge,
  platform,
  activityService,
  getState,
  setStatus,
  refreshActivity,
}) {
  let board = null;
  let game = null;
  let expected = [];
  let ply = 0;
  let session = null;
  let wrongForCurrent = 0;

  function host() {
    return typeof root.querySelector === "function" ? root.querySelector("[data-board-host]") : null;
  }

  function mountBoard({ canMove, orientation, marks }) {
    const container = host();
    if (!container || typeof document === "undefined") return;
    board = new ChessBoard(container, {
      game,
      orientation,
      canMove,
      marks,
      onMove: (move) => {
        void handleMove(move);
      },
      onMarksChange: (nextMarks) => {
        void saveMarks(nextMarks);
      },
    });
  }

  async function saveMarks(marks) {
    const state = getState();
    if (!state.entry) return;
    const existing = state.annotations.find((item) => item.kind === "marks");
    await activityService.saveAnnotation(challenge.challengeId, {
      ...(existing || {}),
      entryId: state.entry.id,
      kind: "marks",
      marks,
    });
    await refreshActivity();
  }

  async function persistSession() {
    if (!session) return;
    session.durationSeconds = Math.max(
      0,
      Math.floor((Date.now() - Date.parse(session.startedAt)) / 1000),
    );
    session = await activityService.saveSession(challenge.challengeId, session);
  }

  async function handleMove(move) {
    const state = getState();
    if (state.mode !== "train" || !session || session.status !== "in-progress") return;
    const expectedMove = expected[ply];
    if (!expectedMove) return;
    let played;
    try {
      played = game.move(move);
    } catch {
      setStatus("That move is not legal.");
      board?.update({ game, canMove: true });
      return;
    }
    if (!played || !movesMatch(played, expectedMove)) {
      if (played) game.undo();
      session.mistakes += 1;
      wrongForCurrent += 1;
      setStatus("Not the expected move. Try again.");
      await persistSession();
      board?.update({ game, canMove: true });
      return;
    }
    if (wrongForCurrent === 0) session.correctFirstTryMoves += 1;
    session.moveRecords.push({ san: played.san, firstTry: wrongForCurrent === 0 });
    wrongForCurrent = 0;
    ply += 1;
    const userColor = session.side === "black" ? "b" : "w";
    while (expected[ply] && expected[ply].color !== userColor) {
      applyExpectedMove(game, expected[ply]);
      ply += 1;
    }
    if (ply >= expected.length) {
      session.status = "completed";
      session.completedAt = new Date().toISOString();
      session.accuracy = session.expectedUserMoves
        ? Math.round((session.correctFirstTryMoves / session.expectedUserMoves) * 100)
        : 100;
      setStatus(`Training complete. ${session.accuracy}% first-try accuracy.`);
      platform.notify("Training session saved.");
      await persistSession();
      board?.update({ game, canMove: false, lastMove: [played.from, played.to] });
      return;
    }
    setStatus("Correct. Continue.");
    await persistSession();
    board?.update({ game, canMove: true, lastMove: [played.from, played.to] });
  }

  return {
    async start(entry, mode) {
      expected = expectedMovesFor(entry);
      const startFen = startFenFor(entry);
      game = new Chess(startFen);
      ply = 0;
      wrongForCurrent = 0;
      const side = userSideFor(entry);
      if (mode === "train") {
        session = createTrainingSession(entry, challenge.challengeId, side);
        const userColor = side === "black" ? "b" : "w";
        while (expected[ply] && expected[ply].color !== userColor) {
          applyExpectedMove(game, expected[ply]);
          ply += 1;
        }
        setStatus(entry.type === "puzzle" ? "Solve the puzzle." : "Play the trained side.");
        await persistSession();
        mountBoard({ canMove: true, orientation: side, marks: [] });
        return;
      }
      session = null;
      const state = getState();
      const marks = state.annotations.find((item) => item.kind === "marks")?.marks || [];
      setStatus(mode === "analyse" ? "Analyse the position." : "");
      if (entry.type !== "note") {
        mountBoard({
          canMove: mode === "analyse",
          orientation: "white",
          marks,
        });
      }
    },

    async step(delta) {
      const state = getState();
      if (!state.entry || state.mode !== "analyse") return;
      ply = Math.max(0, Math.min(expected.length, ply + delta));
      game = replayMoves(startFenFor(state.entry), expected, ply);
      const last = expected[ply - 1];
      board?.update({
        game,
        canMove: true,
        lastMove: last ? [last.from, last.to] : null,
      });
    },

    commentsFor(entry) {
      try {
        return commentsFromPgn(entry.pgn || entry.solutionPgn || "");
      } catch {
        return [];
      }
    },

    noteHtml(entry) {
      return sanitizeRichText(entry.content || "");
    },

    destroy() {
      board = null;
      game = null;
      session = null;
    },
  };
}
