import { PrismaService } from './prisma.service';

/**
 * Returns all descendant org IDs for the given orgId using a recursive CTE.
 * Includes the root orgId itself so callers can use the result in an IN filter.
 */
export async function getDescendantOrgIds(
  prisma: PrismaService,
  orgId: string,
): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    WITH RECURSIVE org_tree AS (
      SELECT id FROM organizations WHERE id = ${orgId}::uuid
      UNION ALL
      SELECT o.id FROM organizations o
      INNER JOIN org_tree t ON o.parent_id = t.id
    )
    SELECT id::text FROM org_tree
  `;
  return rows.map((r) => r.id);
}
