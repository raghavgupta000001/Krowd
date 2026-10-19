import { Controller, Param, ParseUUIDPipe, Sse, UseGuards, type MessageEvent } from '@nestjs/common'
import { PrismaClient } from '@eigen/database'
import {
  ReplaySubject,
  auditTime,
  filter,
  map,
  merge,
  takeUntil,
  timer,
  type Observable,
} from 'rxjs'
import { studioScope } from './catalog'
import { LiveUpdates } from './live'
import { Current, Sessions, type Actor } from './session'

@Controller('api/v2')
export class Streams {
  constructor(
    private db: PrismaClient,
    private live: LiveUpdates,
  ) {}

  private readonly stop = new ReplaySubject<void>(1)
  onModuleDestroy() {
    this.endStreams()
  }

  endStreams() {
    this.stop.next()
    this.stop.complete()
  }

  private pulse() {
    return timer(0, 10000).pipe(map(() => ({ data: { live: this.live.status().live } })))
  }

  @Sse('events/:id/live')
  async event(@Param('id', ParseUUIDPipe) id: string): Promise<Observable<MessageEvent>> {
    const event = await this.db.event.findFirstOrThrow({
      where: { id, published: true },
      select: { id: true },
    })
    return merge(
      this.pulse(),
      this.live.changes.pipe(
        filter((change) => change.eventId === event.id),
        map((data) => ({ data })),
      ),
    ).pipe(takeUntil(this.stop))
  }

  @Sse('studio/live')
  @UseGuards(Sessions)
  async studio(@Current() actor: Actor): Promise<Observable<MessageEvent>> {
    const events = await this.db.event.findMany({
      where: studioScope(actor).visible,
      select: { id: true },
    })
    const allowed = new Set(events.map((e) => e.id))
    // Only wake the client. The follow-up GET rechecks current permissions for all counts.
    const updates = this.live.changes.pipe(
      filter((change) => allowed.has(change.eventId)),
      auditTime(500),
      map(() => ({ data: { refresh: true } })),
    )
    return merge(this.pulse(), updates).pipe(takeUntil(timer(60000)), takeUntil(this.stop))
  }
}
