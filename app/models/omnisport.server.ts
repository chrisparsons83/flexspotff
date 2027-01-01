import { prisma } from '~/db.server';

export async function getActiveSports() {
  return prisma.omniSport.findMany({
    orderBy: {
      name: 'asc',
    },
  });
}
