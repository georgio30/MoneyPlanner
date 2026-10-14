// Express: the web framework that handles requests and routes
import express from 'express';
// CORS: allows the frontend (another port) to call this backend
import cors from 'cors';
// dotenv: loads variables from the .env file into process.env
import dotenv from 'dotenv';

// Read the .env file (must run before using process.env)
dotenv.config();

// Create the Express application
const app = express();

// Use the PORT from .env, or 3000 if it is not set
const PORT = process.env.PORT || 3000;

// Middleware: let the browser frontend talk to this server
app.use(cors());
// Middleware: read JSON sent in request bodies (req.body)
app.use(express.json());

// Route: when someone visits GET /api/health, reply with JSON.
// Used to check that the server is alive.
// (_req is unused, the underscore means "ignore this")
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Start the server and wait for requests on PORT
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
