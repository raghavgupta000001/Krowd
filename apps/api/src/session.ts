import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'
import { PrismaClient, type User } from '@eigen/database'
import { createHash, randomBytes } from 'node:crypto'
import type { Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { OAuth2Client } from 'google-auth-library'
import { z } from 'zod'
import type { Config } from './config'
import { parse } from './input'

const accessSeconds = 15 * 60
const sessionSeconds = 7 * 86400
const random = () => randomBytes(32).toString('base64url')
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
export type Actor = { user: User; sessionId: string; superAdmin: boolean }
type AuthRequest = Request & { actor: Actor }
export const Current = createParamDecorator(
  (_, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthRequest>().actor,
)

@Injectable()
export class Sessions implements CanActivate {
  private readonly secret: string
  constructor(
    private db: PrismaClient,
    @Inject('CONFIG') readonly config: Config,
    private google: OAuth2Client,
  ) {
    this.secret = config.JWT_SECRET ?? random()
  }

  private cookieOptions() {
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: this.config.NODE_ENV === 'production',
      path: '/api',
    }
  }

  private sign(id: string, mobile = false) {
    return jwt.sign({ sid: id }, this.secret, {
      algorithm: 'HS256',
      issuer: 'eigen',
      expiresIn: mobile ? sessionSeconds : accessSeconds,
    })
  }

  private cookies(res: Response, id: string, refresh: string, expiresAt: Date) {
    res.cookie('access', this.sign(id), { ...this.cookieOptions(), maxAge: accessSeconds * 1000 })
    res.cookie('refresh', refresh, { ...this.cookieOptions(), expires: expiresAt })
  }

  clear(res: Response) {
    res.clearCookie('access', this.cookieOptions())
    res.clearCookie('refresh', this.cookieOptions())
  }

  async login(body: unknown, res?: Response) {
    const { googleToken } = parse(z.object({ googleToken: z.string().min(1).max(8192) }), body)
    const ticket = await this.google
      .verifyIdToken({ idToken: googleToken, audience: this.config.GOOGLE_CLIENT_ID })
      .catch(() => {
        throw new UnauthorizedException('Google sign-in failed')
      })
    const profile = ticket.getPayload()
    if (!profile?.sub || !profile.email || profile.email_verified !== true)
      throw new UnauthorizedException('A verified email is required')
    const { sub: googleSub } = profile
    const email = profile.email.trim().toLowerCase()
    const name = profile.name?.trim().slice(0, 80) || email.split('@')[0] || 'Student'
    const refresh = random()
    const session = await this.db.$transaction(async (tx) => {
      const user = await tx.user.upsert({
        where: { googleSub },
        create: { googleSub, email, name },
        update: { email },
      })
      await tx.session.deleteMany({ where: { userId: user.id, expiresAt: { lte: new Date() } } })
      const session = await tx.session.create({
        data: {
          userId: user.id,
          refreshHash: res ? hash(refresh) : null,
          expiresAt: new Date(Date.now() + sessionSeconds * 1000),
        },
        include: { user: true },
      })
      await tx.auditLog.create({
        data: { actorId: user.id, action: 'session.opened', target: session.id },
      })
      return session
    })
    if (res) this.cookies(res, session.id, refresh, session.expiresAt)
    return session
  }

  mobileToken(id: string) {
    return this.sign(id, true)
  }

  async refresh(req: Request, res: Response) {
    const previous = req.cookies.refresh
    if (typeof previous !== 'string') throw new UnauthorizedException()
    const refresh = random()
    const rows = await this.db.session.updateManyAndReturn({
      where: { refreshHash: hash(previous), expiresAt: { gt: new Date() } },
      data: { refreshHash: hash(refresh) },
    })
    const session = rows[0]
    if (!session) throw new UnauthorizedException()
    this.cookies(res, session.id, refresh, session.expiresAt)
  }

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthRequest>()
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] ?? req.cookies.access
    let sessionId: string
    try {
      const claims = jwt.verify(token, this.secret, { algorithms: ['HS256'], issuer: 'eigen' })
      if (typeof claims === 'string' || typeof claims.sid !== 'string') throw new Error()
      sessionId = claims.sid
    } catch {
      throw new UnauthorizedException()
    }
    const session = await this.db.session.findUnique({
      where: { id: sessionId },
      include: { user: true },
    })
    if (!session || session.expiresAt <= new Date()) throw new UnauthorizedException()
    req.actor = {
      sessionId,
      user: session.user,
      superAdmin: session.user.googleSub === this.config.SUPER_ADMIN_SUB,
    }
    return true
  }
}
