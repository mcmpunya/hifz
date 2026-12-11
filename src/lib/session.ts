import { auth } from "@/lib/auth"
import { db } from "@/lib/db"

// Returns the id of the signed-in user, or null when unauthenticated.
// Existing rows are migrated lazily: the first authenticated request claims
// any pre-auth rows (userId null) for the current user, so data recorded
// before OAuth was introduced is not lost. The migration runs at most once
// (guarded by a module flag) since it is pure overhead on later requests.
let claimedLegacyRows = false

export async function currentUserId(): Promise<string | null> {
  const session = await auth()
  if (!session?.user?.id) return null
  const id = session.user.id

  if (!claimedLegacyRows) {
    claimedLegacyRows = true
    await db.verseProgress.updateMany({
      where: { userId: null },
      data: { userId: id },
    })
    await db.activityLog.updateMany({
      where: { userId: null },
      data: { userId: id },
    })
  }

  return id
}
