export const query = async () => [process.env.DATABASE_URL, process.env.DATABASE_POOL ?? '5'].filter(Boolean)
