import dotenv from 'dotenv';
import { createApp } from './app.js';
import { startScheduler } from './services/scheduler.service.js';

dotenv.config({ quiet: true });

const PORT = process.env.PORT || 3000;

const app = createApp();

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  if (process.env.SCHEDULER !== 'off') startScheduler();
});
