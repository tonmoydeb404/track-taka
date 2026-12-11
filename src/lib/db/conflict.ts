import type { RxConflictHandler, WithDeleted } from "rxdb"

type WithUpdatedAt = { updatedAt: string }

/**
 * Last-write-wins on `updatedAt`: the same record edited on two devices
 * converges on the most recent edit instead of always letting the server
 * overwrite the local change.
 *
 * Note: two edits within the same millisecond count as equal and keep the
 * server's copy — acceptable for a single-user finance tracker.
 */
export function lastWriteWins<
  RxDocType extends WithUpdatedAt,
>(): RxConflictHandler<RxDocType> {
  return {
    isEqual: (a: WithDeleted<RxDocType>, b: WithDeleted<RxDocType>) =>
      a.updatedAt === b.updatedAt && a._deleted === b._deleted,
    resolve: ({
      newDocumentState,
      realMasterState,
    }: {
      newDocumentState: WithDeleted<RxDocType>
      realMasterState: WithDeleted<RxDocType>
    }) =>
      Promise.resolve(
        newDocumentState.updatedAt >= realMasterState.updatedAt
          ? newDocumentState
          : realMasterState
      ),
  }
}
