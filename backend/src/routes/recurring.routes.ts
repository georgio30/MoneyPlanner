import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { listBills, createBill, updateBill, deleteBill, payBill, skipBill } from '../controllers/recurring.controller.js';

const router = Router();

router.use(authenticate);
router.get('/', listBills);
router.post('/', createBill);
router.put('/:id', updateBill);
router.delete('/:id', deleteBill);
router.post('/:id/pay', payBill);
router.post('/:id/skip', skipBill);

export default router;
