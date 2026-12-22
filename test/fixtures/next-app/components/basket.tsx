'use client'
import { ask, load, url } from '@/lib/api'

const { NEXT_PUBLIC_CDN } = process.env
const flag = (name: string) => process.env[`NEXT_PUBLIC_${name}`]

export function Basket() {
  return <button onClick={() => { void load(); void ask() }} data-release={process.env.RELEASE} data-flag={flag('FLAG')}>{url} {NEXT_PUBLIC_CDN}</button>
}
