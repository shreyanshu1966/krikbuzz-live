import pg from 'pg';

export function createPool(connectionString) {
  const pool = new pg.Pool({ connectionString, max: 10 });
  // Without this handler, a dropped idle connection would crash the process.
  pool.on('error', (error) => console.error('Idle database connection failed:', error.message));
  return pool;
}
