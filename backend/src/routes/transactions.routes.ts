import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  listTransactions,
  createTransaction,
  deleteTransaction,
} from '../controllers/transactions.controller.js';

const router = Router();

router.use(authenticate);
router.get('/', listTransactions);
router.post('/', createTransaction);
router.delete('/:id', deleteTransaction);

export default router;
