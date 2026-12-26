let tail = Promise.resolve();

/**
 * Same-tab serialisation for Core writes. Later work waits for earlier work
 * to settle, including failures, so one rejected write cannot stall the queue.
 */
export function enqueueWrite(work) {
  const run = tail.then(work, work);
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function resetWriteQueueForTests() {
  tail = Promise.resolve();
}
