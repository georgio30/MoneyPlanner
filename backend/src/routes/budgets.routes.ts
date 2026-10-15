import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { listBudgets, createBudget, updateBudget, deleteBudget } from '../controllers/budgets.controller.js';

const router = Router();

router.use(authenticate);
router.get('/', listBudgets);
router.post('/', createBudget);
router.put('/:id', updateBudget);
router.delete('/:id', deleteBudget);

export default router;
