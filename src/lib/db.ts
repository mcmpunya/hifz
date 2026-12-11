import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

// query logging only in development: per-query console serialization is
// pure overhead on hot API paths in production
export const db =
  globalForPrisma.prisma ??
  new PrismaClient(
    process.env.NODE_ENV === 'production' ? undefined : { log: ['query'] }
  )

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
