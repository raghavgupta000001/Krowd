import { randomBytes } from 'node:crypto'
import { z } from 'zod'

const environment = z.object({
  NODE_ENV: z.enum(['production', 'development', 'test']).default('development'),
  GOOGLE_CLIENT_ID: z
    .string()
    .min(1)
    .default('1038582138858-krl5jmj73vk3776khbqia4ocgqfkkqrl.apps.googleusercontent.com'),
  JWT_SECRET: z.string().min(32).optional(),
  SUPER_ADMIN_SUB: z.string().min(1).optional(),
  PULSE_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  PULSE_BIND: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
  PULSE_TRACES: z.url({ protocol: /^https?$/ }).optional(),
  PULSE_LOKI: z.url({ protocol: /^https?$/ }).optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  OLLAMA_ORIGIN: z.enum(['http://127.0.0.1:11434', 'http://host.docker.internal:11434']).optional(),
  EDGE_SIGNING_KEY: z.string().optional(),
  SURGE_ADDR: z
    .string()
    .regex(/^[a-zA-Z0-9.-]+:[0-9]{1,5}$/)
    .optional(),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
  KAFKA_BROKER: z
    .string()
    .regex(/^[a-zA-Z0-9._-]+:[0-9]{1,5}$/)
    .optional(),
  LIVE_SCOPE: z
    .string()
    .regex(/^[a-z0-9_-]{1,64}$/)
    .default('main'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
})

export function readConfig(env: NodeJS.ProcessEnv) {
  const parsed = environment.safeParse({
    ...env,
    OLLAMA_ORIGIN: env.OLLAMA_ORIGIN || undefined,
    SUPER_ADMIN_SUB: env.SUPER_ADMIN_SUB || undefined,
    JWT_SECRET: env.JWT_SECRET || undefined,
  })
  if (!parsed.success) {
    const keys = parsed.error.issues.map((issue) => issue.path.join('.'))
    throw new Error(`Invalid server configuration: ${keys.join(', ')}`)
  }
  if (Boolean(parsed.data.REDIS_URL) !== Boolean(parsed.data.KAFKA_BROKER))
    throw new Error('Set REDIS_URL and KAFKA_BROKER together')
  if (parsed.data.NODE_ENV === 'production' && (!parsed.data.JWT_SECRET || !env.GOOGLE_CLIENT_ID)) {
    throw new Error('Set JWT_SECRET and GOOGLE_CLIENT_ID in production')
  }
  return {
    ...parsed.data,
    JWT_SECRET: parsed.data.JWT_SECRET ?? randomBytes(32).toString('base64url'),
  }
}

export type Config = ReturnType<typeof readConfig>
