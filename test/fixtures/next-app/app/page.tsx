import { Basket } from '@/components/basket'
import { query } from '@/lib/db'

export default async function Home() {
  return <main data-rows={(await query()).length}><Basket /></main>
}
