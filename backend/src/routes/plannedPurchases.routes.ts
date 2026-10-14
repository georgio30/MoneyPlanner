import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  listPlannedPurchases,
  createPlannedPurchase,
  updatePlannedPurchaseStatus,
  deletePlannedPurchase,
} from '../controllers/plannedPurchases.controller.js';

const router = Router();

router.use(authenticate);
router.get('/', listPlannedPurchases);
router.post('/', createPlannedPurchase);
router.patch('/:id', updatePlannedPurchaseStatus);
router.delete('/:id', deletePlannedPurchase);

export default router;
