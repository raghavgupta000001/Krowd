import { BadRequestException } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import sharp from 'sharp'
import { z } from 'zod'
import { parse } from './input'

export const categories = [
  'Music',
  'Tech',
  'Sports',
  'Dance',
  'Art',
  'Quiz',
  'Gaming',
  'Other',
] as const
const details = z
  .strictObject({
    title: z.string().trim().min(2).max(100),
    location: z.string().trim().min(1).max(150),
    category: z.enum(categories).optional(),
    description: z.string().trim().max(5000).optional(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    opensAt: z.iso.datetime().nullish(),
    closesAt: z.iso.datetime().nullish(),
    capacity: z.number().int().min(1).max(1000000).nullable().optional(),
    minTeamSize: z.number().int().min(1).max(100).optional(),
    maxTeamSize: z.number().int().min(1).max(100).optional(),
    published: z.boolean().optional(),
  })
  .refine((v) => Date.parse(v.startsAt) < Date.parse(v.endsAt), { path: ['endsAt'] })
  .refine(
    (v) =>
      (!v.closesAt || Date.parse(v.closesAt) <= Date.parse(v.endsAt)) &&
      (!v.opensAt || Date.parse(v.opensAt) < Date.parse(v.closesAt ?? v.endsAt)),
    { path: ['registration window'] },
  )

export const PosterUpload = FileInterceptor('poster', {
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1, fieldSize: 32768 },
})

export async function readEvent(body: unknown, file?: { buffer: Buffer }) {
  let input = body
  if (body && typeof body === 'object' && 'event' in body && typeof body.event === 'string') {
    try {
      input = JSON.parse(body.event)
    } catch {
      throw new BadRequestException('Invalid event JSON')
    }
  }
  const data = parse(details, input)
  if (!file) return { data }
  try {
    const image = sharp(file.buffer, { limitInputPixels: 20000000 })
    const meta = await image.metadata()
    if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) > 1) throw new Error()
    const bytes = await image
      .rotate()
      .resize({ width: 1600, height: 1200, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 83 })
      .toBuffer()
    return { data, poster: { bytes: new Uint8Array(bytes) } }
  } catch {
    throw new BadRequestException('Choose a JPEG, PNG or WebP poster under 20 megapixels')
  }
}

export const discoverable = { published: true, cancelledAt: null, archivedAt: null }
export function accepting(at: Date) {
  return {
    ...discoverable,
    endsAt: { gt: at },
    AND: [
      { OR: [{ opensAt: null }, { opensAt: { lte: at } }] },
      { OR: [{ closesAt: null }, { closesAt: { gt: at } }] },
    ],
  }
}
