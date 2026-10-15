import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { changePassword, getMe, listCurrencies, updateMe } from '../controllers/users.controller.js';

const router = Router();

router.get('/currencies', listCurrencies);
router.use(authenticate);
router.get('/me', getMe);
router.put('/me', updateMe);
router.put('/me/password', changePassword);

export default router;
