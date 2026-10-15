import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  listTransactions,
  getTransaction,
  createTransaction,
  updateTransaction,
  deleteTransaction,
  getBalance,
} from '../controllers/transactions.controller.js';

const router = Router();

router.use(authenticate);
router.get('/', listTransactions);
router.get('/balance', getBalance);
router.get('/:id', getTransaction);
router.post('/', createTransaction);
router.put('/:id', updateTransaction);
router.delete('/:id', deleteTransaction);

export default router;
