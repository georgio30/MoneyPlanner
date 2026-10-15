import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

export const pool = mysql.createPool({
  host: process.env.DB_HOST ?? 'localhost',
  user: process.env.DB_USER ?? 'root',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'moneyplanner',
  waitForConnections: true,
  connectionLimit: 10,
  // DATE columns come back as 'YYYY-MM-DD' strings instead of JS Dates shifted
  // by the server timezone. DECIMALs already come back as exact strings.
  dateStrings: ['DATE'],
});
