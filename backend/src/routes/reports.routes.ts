import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { transactionsCsv, monthlySummaryCsv, categoriesCsv } from '../controllers/reports.controller.js';

const router = Router();

router.use(authenticate);
router.get('/transactions.csv', transactionsCsv);
router.get('/monthly-summary.csv', monthlySummaryCsv);
router.get('/categories.csv', categoriesCsv);

export default router;
