import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const button = cva(
  'inline-flex items-center justify-center rounded-lg px-4 py-2.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-4 disabled:opacity-60',
  {
    variants: {
      variant: {
        default: 'bg-slate-950 text-white hover:bg-indigo-700',
        outline: 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-50',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

type Props = ComponentProps<'button'> & VariantProps<typeof button> & { asChild?: boolean }

export function Button({ asChild, variant, className, ...props }: Props) {
  const Component = asChild ? Slot : 'button'
  return <Component className={cn(button({ variant }), className)} {...props} />
}
