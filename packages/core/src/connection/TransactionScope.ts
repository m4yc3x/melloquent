/**
 * Phase 1 placeholder.
 *
 * The Connection itself currently tracks transaction depth via its own
 * `savepointDepth` counter; there is no separate scope object yet. Phase 4
 * introduces explicit `TransactionScope` for `Model.using(scope)` so a model
 * can be temporarily rebound to a transactional connection without mutating
 * the Manager's cache.
 */
export {};
