/**
 * Re-export point for the JoinBuilder, kept in its own file for the silo
 * cross-references and to mirror Eloquent's `JoinClause` structure.
 *
 * The runtime implementation lives in QueryBuilder.ts; this file exists so
 * `import { JoinBuilder } from '@melloquent/core/query/JoinClause'` resolves.
 */
export { JoinBuilder } from './QueryBuilder.ts';
