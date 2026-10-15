import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  getOverview,
  getTrend,
  getDaily,
  getForecast,
  getInsights,
  getAffordability,
} from '../controllers/analytics.controller.js';

const router = Router();

router.use(authenticate);
router.get('/overview', getOverview);
router.get('/trend', getTrend);
router.get('/daily', getDaily);
router.get('/forecast', getForecast);
router.get('/insights', getInsights);
router.get('/affordability', getAffordability);

export default router;
