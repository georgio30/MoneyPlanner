import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  listGoals,
  createGoal,
  updateGoal,
  deleteGoal,
  listContributions,
  addContribution,
  deleteContribution,
} from '../controllers/goals.controller.js';

const router = Router();

router.use(authenticate);
router.get('/', listGoals);
router.post('/', createGoal);
router.put('/:id', updateGoal);
router.delete('/:id', deleteGoal);
router.get('/:id/contributions', listContributions);
router.post('/:id/contributions', addContribution);
router.delete('/:id/contributions/:contributionId', deleteContribution);

export default router;
