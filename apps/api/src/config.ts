import { z } from 'zod'

const environment = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
})

export function readConfig(env: NodeJS.ProcessEnv) {
  const parsed = environment.safeParse(env)
  if (!parsed.success) {
    const keys = parsed.error.issues.map((issue) => issue.path.join('.'))
    throw new Error(`Invalid server configuration: ${keys.join(', ')}`)
  }
  return parsed.data
}
