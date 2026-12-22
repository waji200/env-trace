export const api = import.meta.env.VITE_API
export const missing = import.meta.env.STRIPE_KEY
export const old = process.env.REACT_APP_NAME
export const mode = import.meta.env.MODE
document.title = [api, missing, old, mode].join()
