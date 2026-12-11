/* eslint-disable jsdoc/require-jsdoc -- Repository/service contracts use explicit authorization types. */
import type { AuthorizationAction } from '../actions.ts'
import { exactEntityGrantAllows, type ExactEntityGrant } from '../grants.ts'

export type ExactGrantResolutionOptions = { lock?: boolean }

export interface ExactGrantRepository<Context, EntityType extends string> {
  assertFreshContext(context: Context): void
  resolve(
    context: Context,
    entityType: EntityType,
    entityId: string,
    options?: ExactGrantResolutionOptions
  ): Promise<ExactEntityGrant<EntityType> | null>
}

/** Evaluates exact grants and explicitly distinguishes cached and fresh resolution. */
export class ExactAuthorizationService<Context, EntityType extends string> {
  constructor(private readonly repository: ExactGrantRepository<Context, EntityType>) {}

  async can(
    context: Context,
    entityType: EntityType,
    entityId: string,
    action: AuthorizationAction
  ): Promise<boolean> {
    const grant = await this.repository.resolve(context, entityType, entityId)
    if (!grant) return false
    return exactEntityGrantAllows(grant, entityType, entityId, action)
  }

  async canFresh(
    context: Context,
    entityType: EntityType,
    entityId: string,
    action: AuthorizationAction
  ): Promise<boolean> {
    this.repository.assertFreshContext(context)
    const grant = await this.repository.resolve(context, entityType, entityId, { lock: true })
    if (!grant) return false
    return exactEntityGrantAllows(grant, entityType, entityId, action)
  }
}
