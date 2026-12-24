import { ArgumentsHost, Catch, ExceptionFilter, BadRequestException } from '@nestjs/common'
import { Prisma } from '@krowd/database'
import type { Response } from 'express'
import { z } from 'zod'

export function parse<T>(schema: z.ZodType<T>, body: unknown) {
  const result = schema.safeParse(body)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new BadRequestException(`Invalid ${issue?.path.join('.') || 'request'}`)
  }
  return result.data
}

@Catch(Prisma.PrismaClientKnownRequestError, Prisma.PrismaClientInitializationError)
export class DatabaseErrors implements ExceptionFilter {
  catch(
    err: Prisma.PrismaClientKnownRequestError | Prisma.PrismaClientInitializationError,
    host: ArgumentsHost,
  ) {
    const response = host.switchToHttp().getResponse<Response>()
    if (
      err instanceof Prisma.PrismaClientInitializationError ||
      ['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(err.code)
    ) {
      return response
        .status(503)
        .set('Retry-After', '2')
        .json({ message: 'Database temporarily unavailable' })
    }
    if (err.code === 'P2002') return response.status(409).json({ message: 'Already exists' })
    if (err.code === 'P2025') return response.status(404).json({ message: 'Record not found' })
    if (err.code === 'P2034')
      return response.status(409).json({ message: 'Concurrent update. Please retry.' })
    response.status(500).json({ message: 'Database request failed' })
  }
}
