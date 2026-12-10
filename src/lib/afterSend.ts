/**
 * Work that follows a send (reloading the chat). The host already has the
 * message by then, so a failure here must never read as a failed send: the
 * draft would stay and the next tap would send the prompt twice.
 */
export const afterSend = (work: () => unknown): Promise<void> =>
  Promise.resolve()
    .then(work)
    .then(
      () => {},
      () => {},
    );
