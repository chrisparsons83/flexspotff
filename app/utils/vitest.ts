import { prisma } from '~/db.server';

/**
 * Empties every table. One TRUNCATE for all of them: a statement per table
 * took 2-6 seconds over 75 tables, enough to push a beforeEach past vitest's
 * 10 second hook timeout now and then.
 */
export async function truncateDB() {
  const tablenames = await prisma.$queryRaw<
    Array<{ tablename: string }>
  >`SELECT tablename FROM pg_tables WHERE schemaname='public'`;

  const tables = tablenames
    .filter(({ tablename }) => tablename !== '_prisma_migrations')
    .map(({ tablename }) => `"public"."${tablename}"`);
  if (tables.length === 0) return;

  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${tables.join(', ')} CASCADE;`,
  );
}
