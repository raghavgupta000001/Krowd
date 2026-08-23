import type { Database } from './access'

// Called inside the same transaction as the change. No network calls under the seat lock.
export async function markChanged(tx: Database, eventId: string) {
  await tx.liveChange.upsert({
    where: { eventId },
    create: { eventId },
    update: { revision: { increment: 1 }, pending: true, changedAt: new Date() },
  })
}

export async function flushChanges(
  db: Database,
  send: (batch: { eventId: string; revision: number }[]) => Promise<void>,
) {
  const batch = await db.liveChange.findMany({
    where: { pending: true },
    orderBy: { changedAt: 'asc' },
    take: 100,
    select: { eventId: true, revision: true },
  })
  if (!batch.length) return
  await send(batch)
  // If the broker acknowledged a stale snapshot, leave the latest revision pending.
  await db.liveChange.updateMany({ where: { OR: batch }, data: { pending: false } })
}
