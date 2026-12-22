export const url = process.env.NEXT_PUBLIC_API_URL
export const load = () => fetch(`${process.env.API_URL}/basket`)
export const ask = () => fetch('https://api.openai.com/v1/responses', { headers: { authorization: `Bearer ${process.env.NEXT_PUBLIC_OPENAI_API_KEY}` } })
