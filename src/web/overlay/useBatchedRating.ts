import { useEffect, useRef, useState } from "react";
import { createVoteBatcher, type VoteSnapshot } from "../../shared/edgeStates";

/** Display-only 250ms batching of score/vote readouts. Server totals are untouched. */
export function useBatchedRating(songId: string, average: number | null, votes: number): VoteSnapshot {
  const [shown, setShown] = useState<VoteSnapshot>({ songId, average, votes });
  const batcher = useRef<ReturnType<typeof createVoteBatcher> | null>(null);
  if (batcher.current === null) {
    batcher.current = createVoteBatcher((snapshot) => setShown(snapshot));
  }
  useEffect(() => {
    batcher.current?.push({ songId, average, votes });
  }, [songId, average, votes]);
  useEffect(() => () => batcher.current?.reset(), []);
  // Until the first flush, and immediately after a song change, show the incoming snapshot
  // only when it belongs to the current song; otherwise keep the last flushed value.
  if (shown.songId !== songId) return { songId, average, votes };
  return shown;
}
