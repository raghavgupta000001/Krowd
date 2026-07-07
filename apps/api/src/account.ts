import { Body, Controller, Get, HttpCode, Patch, Post, Req, Res, UseGuards } from '@nestjs/common'
import { PrismaClient } from '@eigen/database'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { Current, Sessions, type Actor } from './session'
import { parse } from './input'

@Controller()
export class AccountController {
  constructor(
    private db: PrismaClient,
    private sessions: Sessions,
  ) {}

  @Get('api/v2/auth/config')
  config() {
    return { clientId: this.sessions.config.GOOGLE_CLIENT_ID }
  }

  @Post('api/v2/auth/google')
  @HttpCode(200)
  async login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    await this.sessions.login(body, res)
    return { signedIn: true }
  }

  @Post('api/v1/users/login/google')
  @HttpCode(200)
  async mobileLogin(@Body() body: unknown) {
    const { user, id } = await this.sessions.login(body)
    const clubs = await this.db.clubMembership.findMany({
      where: { userId: user.id },
      include: { club: true },
    })
    return {
      data: {
        token: this.sessions.mobileToken(id),
        user: {
          _id: user.id,
          email: user.email,
          name: user.name,
          qrCodeIdentifier: user.qrCodeIdentifier,
          roles: clubs.length ? ['STUDENT', 'CLUB_MEMBER'] : ['STUDENT'],
          clubMemberships: clubs.map((c) => c.club.name),
        },
      },
    }
  }

  @Post('api/v2/auth/refresh')
  @HttpCode(204)
  refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.sessions.refresh(req, res)
  }

  @Get('api/v2/me')
  @UseGuards(Sessions)
  profile(@Current() { user, superAdmin }: Actor) {
    const { id, name, email, affiliation } = user
    return { id, name, email, affiliation, superAdmin }
  }

  @Patch('api/v2/me')
  @UseGuards(Sessions)
  async update(@Current() { user }: Actor, @Body() body: unknown) {
    const data = parse(
      z.strictObject({
        name: z.string().trim().min(1).max(80),
        affiliation: z.string().trim().max(120).nullable(),
      }),
      body,
    )
    await this.db.$transaction([
      this.db.user.update({ where: { id: user.id }, data }),
      this.db.auditLog.create({
        data: { actorId: user.id, action: 'profile.updated', target: user.id },
      }),
    ])
    return data
  }

  @Post(['api/v2/auth/logout', 'api/v1/users/logout', 'api/v2/auth/logout-all'])
  @UseGuards(Sessions)
  @HttpCode(204)
  async logout(
    @Current() { user, sessionId }: Actor,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const all = req.path.endsWith('/logout-all')
    await this.db.$transaction([
      this.db.session.deleteMany({ where: { userId: user.id, ...(all ? {} : { id: sessionId }) } }),
      this.db.auditLog.create({
        data: {
          actorId: user.id,
          action: all ? 'session.revoked-all' : 'session.closed',
          target: sessionId,
        },
      }),
    ])
    this.sessions.clear(res)
  }
}
