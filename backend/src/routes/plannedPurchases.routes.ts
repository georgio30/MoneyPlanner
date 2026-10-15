import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  listPlannedPurchases,
  getPlannedPurchase,
  createPlannedPurchase,
  updatePlannedPurchase,
  updatePlannedPurchaseStatus,
  deletePlannedPurchase,
  buyPlannedPurchase,
} from '../controllers/plannedPurchases.controller.js';
import { addQuote, deleteQuote } from '../controllers/priceQuotes.controller.js';

const router = Router();

router.use(authenticate);
router.get('/', listPlannedPurchases);
router.post('/', createPlannedPurchase);
router.get('/:id', getPlannedPurchase);
router.put('/:id', updatePlannedPurchase);
router.patch('/:id', updatePlannedPurchaseStatus);
router.delete('/:id', deletePlannedPurchase);
router.post('/:id/buy', buyPlannedPurchase);
router.post('/:id/quotes', addQuote);
router.delete('/:id/quotes/:quoteId', deleteQuote);

export default router;
